import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startApp, type RunningApp } from '../server/app';
import { AuthService } from '../server/auth';

const PW = 'correct horse battery';

describe('auth', () => {
  let app: RunningApp;
  let auth: AuthService;
  let base: string;
  const post = (p: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

  beforeAll(async () => {
    auth = new AuthService({ dbPath: ':memory:' });
    app = await startApp({ port: 0, host: '127.0.0.1', auth, allowedOrigins: ['https://pisco.example'] });
    base = `http://127.0.0.1:${app.port}`;
  });
  afterAll(async () => {
    await app.close();
    auth.close();
  });

  it('reports that login is required', async () => {
    expect(await (await fetch(base + '/api/config')).json()).toEqual({ authRequired: true, signup: 'invite' });
  });

  it('rejects signup without a valid invite and accepts a real one only once', async () => {
    expect((await post('/api/register', { username: 'alice', password: PW, invite: 'NOPE-NOPE-NOPE' })).status).toBe(403);
    const invite = auth.createInvite();
    const ok = await post('/api/register', { username: 'alice', password: PW, invite });
    expect(ok.status).toBe(201);
    const second = await post('/api/register', { username: 'bob', password: PW, invite });
    expect(second.status).toBe(403);
  });

  it('validates usernames and password length', async () => {
    const invite = auth.createInvite();
    expect((await post('/api/register', { username: 'a b', password: PW, invite })).status).toBe(400);
    expect((await post('/api/register', { username: 'carol', password: 'short', invite })).status).toBe(400);
    // The invite was not burned by the failed attempts.
    expect((await post('/api/register', { username: 'carol', password: PW, invite })).status).toBe(201);
  });

  it('refuses a duplicate username, case insensitive, without burning the invite', async () => {
    const invite = auth.createInvite();
    expect((await post('/api/register', { username: 'ALICE', password: PW, invite })).status).toBe(409);
    expect((await post('/api/register', { username: 'dave', password: PW, invite })).status).toBe(201);
  });

  it('logs in, resolves the session and logs out', async () => {
    const bad = await post('/api/login', { username: 'alice', password: 'wrong password!' });
    expect(bad.status).toBe(401);
    const res = await post('/api/login', { username: 'Alice', password: PW });
    const { token, username } = (await res.json()) as { token: string; username: string };
    expect(username).toBe('alice');
    const me = await fetch(base + '/api/me', { headers: { authorization: `Bearer ${token}` } });
    expect(await me.json()).toEqual({ username: 'alice', isAdmin: false });
    await post('/api/logout', {}, { authorization: `Bearer ${token}` });
    expect((await fetch(base + '/api/me', { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
  });

  it('does not store the password or the raw token', () => {
    const rows = (auth as unknown as { db: { prepare: (s: string) => { all: () => Record<string, unknown>[] } } }).db;
    const dump = JSON.stringify([...rows.prepare('SELECT * FROM users').all(), ...rows.prepare('SELECT * FROM sessions').all()]);
    expect(dump).not.toContain(PW);
    expect(dump).toContain('scrypt$');
  });

  it('lets only admins create invites', async () => {
    const login = async () => (await (await post('/api/login', { username: 'alice', password: PW })).json()) as { token: string; isAdmin: boolean };
    const before = await login();
    expect(before.isAdmin).toBe(false);
    const headers = { authorization: `Bearer ${before.token}` };
    expect((await post('/api/admin/invites', {})).status).toBe(401);
    expect((await post('/api/admin/invites', {}, headers)).status).toBe(403);
    expect(auth.setAdmin('ALICE', true)).toBe(true);
    const res = await post('/api/admin/invites', {}, headers);
    expect(res.status).toBe(201);
    const { invite } = (await res.json()) as { invite: string };
    expect((await post('/api/register', { username: 'erin', password: PW, invite })).status).toBe(201);
    auth.setAdmin('alice', false);
    expect((await post('/api/admin/invites', {}, headers)).status).toBe(403);
  });

  it('lists invites with who used them and revokes unused ones', async () => {
    auth.setAdmin('alice', true);
    const { token } = (await (await post('/api/login', { username: 'alice', password: PW })).json()) as { token: string };
    const headers = { authorization: `Bearer ${token}` };
    const list = async () =>
      ((await (await fetch(base + '/api/admin/invites', { headers })).json()) as { invites: { id: number; hint: string; code: string | null; status: string; usedBy: string | null }[] }).invites;
    const storedCodes = () =>
      (auth as unknown as { db: { prepare: (s: string) => { all: () => { code: string | null }[] } } }).db
        .prepare('SELECT code FROM invites')
        .all()
        .map((r) => r.code);

    const used = auth.createInvite();
    await post('/api/register', { username: 'frank', password: PW, invite: used });
    const spare = auth.createInvite();
    const find = async (code: string) => (await list()).find((i) => i.hint === code.slice(0, 4))!;

    // Available invites carry the full code so admins can copy it; used ones drop it, in the API and in the database.
    expect(await find(used)).toMatchObject({ status: 'used', usedBy: 'frank', code: null });
    expect(await find(spare)).toMatchObject({ status: 'available', usedBy: null, code: spare });
    expect(storedCodes()).not.toContain(used);

    const { id } = await find(spare);
    expect((await post('/api/admin/invites/revoke', { id }, headers)).status).toBe(200);
    expect(await find(spare)).toMatchObject({ status: 'revoked', code: null });
    expect(storedCodes()).not.toContain(spare);
    expect(await auth.register('grace', PW, spare)).toEqual({ ok: false, code: 'BAD_INVITE' });
    expect((await post('/api/admin/invites/revoke', { id }, headers)).status).toBe(409);
    expect((await post('/api/admin/invites/revoke', { id: (await find(used)).id }, headers)).status).toBe(409);

    auth.setAdmin('alice', false);
    expect((await fetch(base + '/api/admin/invites', { headers })).status).toBe(403);
    expect((await post('/api/admin/invites/revoke', { id }, headers)).status).toBe(403);
  });

  it('locks a username out after repeated failures', async () => {
    let last = 0;
    for (let i = 0; i < 9; i++) last = (await post('/api/login', { username: 'dave', password: 'wrong password!' })).status;
    expect(last).toBe(429);
    expect((await post('/api/login', { username: 'dave', password: PW })).status).toBe(429);
  });

  it('only allows listed origins on the API', async () => {
    const evil = await fetch(base + '/api/config', { headers: { origin: 'https://evil.example' } });
    expect(evil.status).toBe(403);
    const good = await fetch(base + '/api/config', { headers: { origin: 'https://pisco.example' } });
    expect(good.headers.get('access-control-allow-origin')).toBe('https://pisco.example');
  });

  it('sends security headers on the app shell', async () => {
    const r = await fetch(base + '/');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });

  describe('websocket', () => {
    const open = (headers: Record<string, string> = {}) =>
      new Promise<{ ws: WebSocket; msgs: { type: string; code?: string; username?: string }[] }>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, { headers });
        const msgs: { type: string; code?: string }[] = [];
        ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
        ws.on('open', () => resolve({ ws, msgs }));
        ws.on('error', reject);
      });
    const waitFor = async (cond: () => boolean) => {
      for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
      expect(cond()).toBe(true);
    };

    it('rejects a foreign Origin', async () => {
      await expect(open({ origin: 'https://evil.example' })).rejects.toThrow();
    });

    it('refuses game messages before authentication and closes the socket', async () => {
      const { ws, msgs } = await open();
      const closed = new Promise<number>((r) => ws.on('close', (c) => r(c)));
      ws.send(JSON.stringify({ type: 'createRoom', name: 'x' }));
      expect(await closed).toBe(4401);
      expect(msgs.some((m) => m.code === 'UNAUTHENTICATED')).toBe(true);
    });

    it('rejects a bad token', async () => {
      const { ws, msgs } = await open();
      const closed = new Promise<number>((r) => ws.on('close', (c) => r(c)));
      ws.send(JSON.stringify({ type: 'auth', token: 'nope' }));
      expect(await closed).toBe(4401);
      expect(msgs.some((m) => m.code === 'UNAUTHENTICATED')).toBe(true);
    });

    it('uses the account name, ignoring the name the client sends', async () => {
      const res = await post('/api/login', { username: 'alice', password: PW });
      const { token } = (await res.json()) as { token: string };
      const { ws, msgs } = await open({ origin: 'https://pisco.example' });
      ws.send(JSON.stringify({ type: 'auth', token }));
      await waitFor(() => msgs.some((m) => m.type === 'authed' && m.username === 'alice'));
      ws.send(JSON.stringify({ type: 'createRoom', name: 'Mallory' }));
      await waitFor(() => msgs.some((m) => m.type === 'room'));
      const room = msgs.find((m) => m.type === 'room') as unknown as { players: { name: string }[] };
      expect(room.players.map((p) => p.name)).toEqual(['alice']);
      ws.close();
    });
  });
});
