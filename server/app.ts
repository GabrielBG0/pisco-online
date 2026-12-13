import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Hub, type HubOptions } from './hub';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

export interface AppOptions extends HubOptions {
  port?: number;
  host?: string;
  /** Folder with the built client. */
  staticDir?: string;
}

export interface RunningApp {
  hub: Hub;
  server: http.Server;
  port: number;
  close: () => Promise<void>;
}

/**
 * Starts the HTTP server (static client) and the WebSocket endpoint at /ws.
 * @param opts Port (0 for ephemeral), host, static directory and hub options.
 * @returns Handles to stop it and the real port.
 */
export function startApp(opts: AppOptions = {}): Promise<RunningApp> {
  const staticDir = opts.staticDir ? path.resolve(opts.staticDir) : null;
  const hub = new Hub(opts);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return void res.end('ok');
    }
    if (!staticDir || !fs.existsSync(staticDir)) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return void res.end('Pisco server is running. The client is not built yet (npm run build), or use npm run dev.');
    }
    let rel: string;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      return void res.end();
    }
    let file = path.join(staticDir, path.normalize(rel));
    if (!file.startsWith(staticDir)) {
      res.writeHead(403);
      return void res.end();
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(staticDir, 'index.html');
    const ext = path.extname(file);
    const headers: Record<string, string> = {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    };
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') return void socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => hub.attach(ws));
  });

  return new Promise((resolve) => {
    server.listen(opts.port ?? 0, opts.host ?? '0.0.0.0', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        hub,
        server,
        port,
        close: () =>
          new Promise<void>((done) => {
            hub.close();
            wss.close();
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}
