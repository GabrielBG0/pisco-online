/**
 * Accounts, invites and sessions. SQLite (node:sqlite) keeps everything in one file.
 * Passwords are hashed with scrypt, session tokens are random and only their SHA-256 is stored.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import type { DatabaseSync as Db } from 'node:sqlite';

// Loaded through require so bundlers and test runners keep the "node:" prefix (sqlite has no unprefixed alias).
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

export type SignupMode = 'invite' | 'open' | 'closed';

export const USERNAME_RE = /^[A-Za-z0-9_-]{3,16}$/;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 64 } as const;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type AuthErrorCode =
  | 'BAD_USERNAME'
  | 'WEAK_PASSWORD'
  | 'USERNAME_TAKEN'
  | 'BAD_INVITE'
  | 'SIGNUP_CLOSED'
  | 'BAD_CREDENTIALS';

export interface Session {
  token: string;
  username: string;
  isAdmin: boolean;
}
export interface InviteInfo {
  id: number;
  /** First characters of the code, to tell invites apart. Empty for invites made before this was stored. */
  hint: string;
  /** Full code while the invite is still available; null once used or revoked, and for invites made before codes were kept. */
  code: string | null;
  createdAt: number;
  status: 'available' | 'used' | 'revoked';
  usedBy: string | null;
  usedAt: number | null;
}
export interface AuthUser {
  id: number;
  username: string;
  isAdmin: boolean;
}
export type AuthResult = { ok: true; session: Session } | { ok: false; code: AuthErrorCode };

export interface AuthOptions {
  /** Path of the SQLite file, or ':memory:'. */
  dbPath: string;
  signup?: SignupMode;
  sessionDays?: number;
  now?: () => number;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

function scryptAsync(pw: string, salt: Buffer, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(pw.normalize('NFKC'), salt, SCRYPT.keylen, { N, r, p, maxmem: 128 * N * r * 2 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, key] = stored.split('$');
  if (alg !== 'scrypt' || !n || !r || !p || !salt || !key) return false;
  const want = Buffer.from(key, 'base64');
  const got = await scryptAsync(pw, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Strips separators and case so "abcd-efgh" and "ABCDEFGH" are the same invite. */
const normalizeInvite = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '');

export class AuthService {
  readonly signup: SignupMode;
  private db: Db;
  private now: () => number;
  private sessionMs: number;
  /** Hash checked when the user does not exist, so timing does not reveal valid usernames. */
  private dummyHash: Promise<string>;

  constructor(opts: AuthOptions) {
    this.signup = opts.signup ?? 'invite';
    this.now = opts.now ?? Date.now;
    this.sessionMs = (opts.sessionDays ?? 30) * 86_400_000;
    if (opts.dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(opts.dbPath)), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(opts.dbPath);
    if (opts.dbPath !== ':memory:') fs.chmodSync(opts.dbPath, 0o600);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL,
        username_lc TEXT NOT NULL UNIQUE,
        pass_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS invites (
        code_hash TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        used_by INTEGER REFERENCES users(id),
        used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `);
    // Added after the first release, so existing databases get the column here.
    const columns = this.db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
    if (!columns.some((c) => c.name === 'is_admin')) this.db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
    const inviteColumns = this.db.prepare('PRAGMA table_info(invites)').all() as { name: string }[];
    if (!inviteColumns.some((c) => c.name === 'hint')) this.db.exec("ALTER TABLE invites ADD COLUMN hint TEXT NOT NULL DEFAULT ''");
    if (!inviteColumns.some((c) => c.name === 'revoked_at')) this.db.exec('ALTER TABLE invites ADD COLUMN revoked_at INTEGER');
    if (!inviteColumns.some((c) => c.name === 'code')) this.db.exec('ALTER TABLE invites ADD COLUMN code TEXT');
    this.dummyHash = hashPassword(randomBytes(12).toString('hex'));
    this.purgeExpired();
  }

  close() {
    this.db.close();
  }

  purgeExpired() {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(this.now());
  }

  /**
   * Creates a single use invite code and returns it. The code is also kept in clear while unused so admins can copy it
   * from the invite list; it is cleared as soon as the invite is used or revoked, leaving only the hash.
   */
  createInvite(): string {
    let raw = '';
    for (let i = 0; i < 12; i++) raw += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
    const code = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
    this.db.prepare('INSERT INTO invites (code_hash, created_at, hint, code) VALUES (?, ?, ?, ?)').run(sha256(raw), this.now(), raw.slice(0, 4), code);
    return code;
  }

  /** Newest first. */
  listInvites(limit = 200): InviteInfo[] {
    const rows = this.db
      .prepare(
        `SELECT i.rowid AS id, i.hint, i.code, i.created_at, i.used_at, i.used_by, i.revoked_at, u.username
         FROM invites i LEFT JOIN users u ON u.id = i.used_by ORDER BY i.created_at DESC, i.rowid DESC LIMIT ?`,
      )
      .all(limit) as { id: number; hint: string; code: string | null; created_at: number; used_at: number | null; used_by: number | null; revoked_at: number | null; username: string | null }[];
    return rows.map((r) => {
      const status = r.used_by !== null ? 'used' : r.revoked_at !== null ? 'revoked' : 'available';
      return {
        id: r.id,
        hint: r.hint,
        code: status === 'available' ? r.code : null,
        createdAt: r.created_at,
        status,
        usedBy: r.username,
        usedAt: r.used_at,
      };
    });
  }

  /** Disables an unused invite. Returns false when it does not exist, was used or was already revoked. */
  revokeInvite(id: number): boolean {
    const res = this.db.prepare('UPDATE invites SET revoked_at = ?, code = NULL WHERE rowid = ? AND used_by IS NULL AND revoked_at IS NULL').run(this.now(), id);
    return Number(res.changes) === 1;
  }

  private issue(userId: number, username: string, isAdmin: boolean): Session {
    const token = randomBytes(32).toString('base64url');
    const t = this.now();
    this.db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(sha256(token), userId, t, t + this.sessionMs);
    return { token, username, isAdmin };
  }

  async register(username: string, password: string, invite: string): Promise<AuthResult> {
    if (this.signup === 'closed') return { ok: false, code: 'SIGNUP_CLOSED' };
    if (!USERNAME_RE.test(username)) return { ok: false, code: 'BAD_USERNAME' };
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return { ok: false, code: 'WEAK_PASSWORD' };
    const inviteHash = this.signup === 'invite' ? sha256(normalizeInvite(invite)) : null;
    if (inviteHash) {
      const row = this.db.prepare('SELECT used_by, revoked_at FROM invites WHERE code_hash = ?').get(inviteHash) as { used_by: number | null; revoked_at: number | null } | undefined;
      if (!row || row.used_by !== null || row.revoked_at !== null) return { ok: false, code: 'BAD_INVITE' };
    }
    const passHash = await hashPassword(password);
    // node:sqlite is synchronous, so this block cannot interleave with another request.
    try {
      this.db.exec('BEGIN IMMEDIATE');
      if (inviteHash) {
        const claim = this.db.prepare('UPDATE invites SET used_at = ?, code = NULL WHERE code_hash = ? AND used_by IS NULL AND revoked_at IS NULL').run(this.now(), inviteHash);
        if (Number(claim.changes) !== 1) {
          this.db.exec('ROLLBACK');
          return { ok: false, code: 'BAD_INVITE' };
        }
      }
      const res = this.db
        .prepare('INSERT INTO users (username, username_lc, pass_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(username, username.toLowerCase(), passHash, this.now());
      const id = Number(res.lastInsertRowid);
      if (inviteHash) this.db.prepare('UPDATE invites SET used_by = ? WHERE code_hash = ?').run(id, inviteHash);
      this.db.exec('COMMIT');
      return { ok: true, session: this.issue(id, username, false) };
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* no open transaction */
      }
      if (/UNIQUE/i.test((err as Error).message)) return { ok: false, code: 'USERNAME_TAKEN' };
      throw err;
    }
  }

  async login(username: string, password: string): Promise<AuthResult> {
    const row = this.db.prepare('SELECT id, username, pass_hash, is_admin FROM users WHERE username_lc = ?').get(username.toLowerCase()) as
      | { id: number; username: string; pass_hash: string; is_admin: number }
      | undefined;
    const ok = await verifyPassword(password.slice(0, PASSWORD_MAX), row?.pass_hash ?? (await this.dummyHash));
    if (!row || !ok) return { ok: false, code: 'BAD_CREDENTIALS' };
    return { ok: true, session: this.issue(row.id, row.username, row.is_admin === 1) };
  }

  /** Resolves a session token to its user, or null when unknown or expired. */
  verify(token: string): AuthUser | null {
    const row = this.db
      .prepare('SELECT u.id, u.username, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
      .get(sha256(token), this.now()) as { id: number; username: string; is_admin: number } | undefined;
    return row ? { id: row.id, username: row.username, isAdmin: row.is_admin === 1 } : null;
  }

  /** Grants or removes the admin role. Returns false when there is no such user. */
  setAdmin(username: string, admin: boolean): boolean {
    const res = this.db.prepare('UPDATE users SET is_admin = ? WHERE username_lc = ?').run(admin ? 1 : 0, username.toLowerCase());
    return Number(res.changes) === 1;
  }

  logout(token: string) {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }
}
