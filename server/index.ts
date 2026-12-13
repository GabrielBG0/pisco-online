import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from './app';

const here = path.dirname(fileURLToPath(import.meta.url));
// Built layout: dist/server/index.js and dist/client. Dev layout: server/index.ts, client served by Vite.
const staticDir = [path.resolve(here, '../client'), path.resolve(here, '../dist/client')].find((p) =>
  fs.existsSync(path.join(p, 'index.html')),
);

const port = Number(process.env.PORT ?? 3000);
const app = await startApp({ port, host: '0.0.0.0', staticDir: staticDir ?? path.resolve(here, '../dist/client'), log: (m) => console.error(m) });

console.log(`\nPisco is running.`);
console.log(`  Local:   http://localhost:${app.port}`);
for (const list of Object.values(os.networkInterfaces())) {
  for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) console.log(`  Network: http://${i.address}:${app.port}  (same Wi-Fi)`);
}
console.log(`\nFor friends on mobile data run:  cloudflared tunnel --url http://localhost:${app.port}\n`);

const stop = () => app.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
