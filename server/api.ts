/**
 * HTTP API for accounts: /api/config, /api/register, /api/login, /api/logout, /api/me, /api/admin/invites[/revoke].
 * The client may live on another origin (Vercel), so sessions travel in an Authorization header, not cookies.
 */
import type http from 'node:http';
import { PASSWORD_MAX, type AuthService } from './auth';
import { RateLimiter } from './ratelimit';

export interface ApiOptions {
  auth: AuthService | null;
  /** Origins allowed to call the API and open the WebSocket (besides the server's own). */
  allowedOrigins: string[];
  /** Read the client IP from X-Forwarded-For (only when a trusted reverse proxy sets it). */
  trustProxy: boolean;
}

const MAX_BODY = 2048;

export function clientIp(req: http.IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = String(req.headers['x-forwarded-for'] ?? '').split(',');
    const last = xff[xff.length - 1]?.trim();
    if (last) return last;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

/** True when the Origin header is absent, same-origin, or in the allowlist. */
export function originAllowed(req: http.IncomingMessage, allowed: string[]): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (allowed.includes(origin)) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req: http.IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return resolve(null);
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
        resolve(typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : '');

const bearer = (req: http.IncomingMessage) => {
  const h = String(req.headers.authorization ?? '');
  return h.startsWith('Bearer ') ? h.slice(7).trim().slice(0, 128) : '';
};

const STATUS: Record<string, number> = {
  BAD_USERNAME: 400,
  WEAK_PASSWORD: 400,
  BAD_REQUEST: 400,
  BAD_CREDENTIALS: 401,
  BAD_INVITE: 403,
  SIGNUP_CLOSED: 403,
  USERNAME_TAKEN: 409,
  TOO_MANY_ATTEMPTS: 429,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
};

/**
 * Builds the /api request handler.
 * @param opts Auth service and network policy.
 * @returns A function that answers /api requests and returns true when it handled one.
 */
export function createApi(opts: ApiOptions) {
  const loginFailsByIp = new RateLimiter(10, 15 * 60_000);
  const loginFailsByUser = new RateLimiter(8, 15 * 60_000);
  const registerByIp = new RateLimiter(10, 60 * 60_000);
  const invitesByAdmin = new RateLimiter(30, 60 * 60_000);
  const sweeper = setInterval(() => [loginFailsByIp, loginFailsByUser, registerByIp, invitesByAdmin].forEach((l) => l.sweep()), 10 * 60_000);
  sweeper.unref();

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return false;

    if (!originAllowed(req, opts.allowedOrigins)) {
      send(res, 403, { error: 'BAD_ORIGIN' });
      return true;
    }
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'content-type, authorization',
        'access-control-max-age': '600',
      });
      res.end();
      return true;
    }

    const auth = opts.auth;
    if (url.pathname === '/api/config' && req.method === 'GET') {
      send(res, 200, { authRequired: !!auth, signup: auth?.signup ?? 'closed' });
      return true;
    }
    if (!auth) {
      send(res, 404, { error: 'NOT_FOUND' });
      return true;
    }
    const ip = clientIp(req, opts.trustProxy);

    if (url.pathname === '/api/me' && req.method === 'GET') {
      const user = auth.verify(bearer(req));
      return send(res, user ? 200 : 401, user ? { username: user.username, isAdmin: user.isAdmin } : { error: 'UNAUTHENTICATED' }), true;
    }
    if (url.pathname.startsWith('/api/admin/')) {
      // The role is read from the database on every request, never taken from the client.
      const user = auth.verify(bearer(req));
      if (!user) return send(res, 401, { error: 'UNAUTHENTICATED' }), true;
      if (!user.isAdmin) return send(res, 403, { error: 'FORBIDDEN' }), true;

      if (url.pathname === '/api/admin/invites' && req.method === 'GET') return send(res, 200, { invites: auth.listInvites() }), true;
      if (url.pathname === '/api/admin/invites' && req.method === 'POST') {
        if (invitesByAdmin.blocked(String(user.id))) return send(res, 429, { error: 'TOO_MANY_ATTEMPTS' }), true;
        invitesByAdmin.hit(String(user.id));
        return send(res, 201, { invite: auth.createInvite() }), true;
      }
      if (url.pathname === '/api/admin/invites/revoke' && req.method === 'POST') {
        const id = (await readJson(req))?.id;
        if (typeof id !== 'number' || !Number.isSafeInteger(id)) return send(res, 400, { error: 'BAD_REQUEST' }), true;
        const ok = auth.revokeInvite(id);
        return send(res, ok ? 200 : 409, ok ? { ok: true } : { error: 'NOT_REVOCABLE' }), true;
      }
      return send(res, 404, { error: 'NOT_FOUND' }), true;
    }
    if (url.pathname === '/api/logout' && req.method === 'POST') {
      const token = bearer(req);
      if (token) auth.logout(token);
      return send(res, 200, { ok: true }), true;
    }
    if ((url.pathname === '/api/login' || url.pathname === '/api/register') && req.method === 'POST') {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'BAD_REQUEST' }), true;
      const username = str(body.username, 32);
      const password = str(body.password, PASSWORD_MAX);
      if (!username || !password) return send(res, 400, { error: 'BAD_REQUEST' }), true;

      if (url.pathname === '/api/login') {
        const userKey = username.toLowerCase();
        if (loginFailsByIp.blocked(ip) || loginFailsByUser.blocked(userKey)) return send(res, 429, { error: 'TOO_MANY_ATTEMPTS' }), true;
        const r = await auth.login(username, password);
        if (!r.ok) {
          loginFailsByIp.hit(ip);
          loginFailsByUser.hit(userKey);
          return send(res, STATUS[r.code] ?? 400, { error: r.code }), true;
        }
        loginFailsByUser.reset(userKey);
        return send(res, 200, r.session), true;
      }

      if (registerByIp.blocked(ip)) return send(res, 429, { error: 'TOO_MANY_ATTEMPTS' }), true;
      registerByIp.hit(ip);
      const r = await auth.register(username, password, str(body.invite, 64));
      return r.ok ? send(res, 201, r.session) : send(res, STATUS[r.code] ?? 400, { error: r.code }), true;
    }
    send(res, 404, { error: 'NOT_FOUND' });
    return true;
  }

  return { handle, stop: () => clearInterval(sweeper) };
}
