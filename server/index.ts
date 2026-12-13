import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from './app';
import { AuthService, type SignupMode } from './auth';

const here = path.dirname(fileURLToPath(import.meta.url));
// Built layout: dist/server/index.js and dist/client. Dev layout: server/index.ts, client served by Vite.
const staticDir = [path.resolve(here, '../client'), path.resolve(here, '../dist/client')].find((p) =>
  fs.existsSync(path.join(p, 'index.html')),
);

// Configuration (environment):
//   PORT             listen port (default 3000)
//   HOST             bind address (default 0.0.0.0; use 127.0.0.1 behind a reverse proxy)
//   AUTH             "off" disables login (LAN play only). Default: login required.
//   SIGNUP           invite (default) | open | closed
//   DB_PATH          SQLite file (default ./data/pisco.db)
//   ALLOWED_ORIGINS  comma separated origins of the web client, for example https://pisco.vercel.app
//   TRUST_PROXY      "1" when behind Caddy/nginx so the client IP comes from X-Forwarded-For
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const authOn = process.env.AUTH !== 'off';
const signup = (['invite', 'open', 'closed'].includes(process.env.SIGNUP ?? '') ? process.env.SIGNUP : 'invite') as SignupMode;
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
const auth = authOn ? new AuthService({ dbPath: process.env.DB_PATH ?? path.resolve('data/pisco.db'), signup }) : undefined;

const app = await startApp({
  port,
  host,
  staticDir: staticDir ?? path.resolve(here, '../dist/client'),
  log: (m) => console.error(m),
  auth,
  allowedOrigins,
  trustProxy: process.env.TRUST_PROXY === '1',
});

console.log(`\nPisco is running. Login: ${authOn ? `required (signup: ${signup})` : 'OFF (anyone who can reach this port can play)'}`);
console.log(`  Local:   http://localhost:${app.port}`);
if (host !== '127.0.0.1' && host !== 'localhost') {
  try {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) console.log(`  Network: http://${i.address}:${app.port}  (same Wi-Fi)`);
    }
  } catch {
    /* interface listing can be blocked by a sandbox; it is only a convenience */
  }
}
if (authOn && signup === 'invite') console.log(`\nCreate an invite with:  npm run invite`);
console.log('');

const stop = () => app.close().then(() => {
  auth?.close();
  process.exit(0);
});
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
