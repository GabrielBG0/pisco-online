import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Hub, type HubOptions } from './hub';
import { clientIp, createApi, originAllowed } from './api';
import type { AuthService } from './auth';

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
  /** Accounts. When set, the API and WebSocket require login; when absent the server is open (LAN play, tests). */
  auth?: AuthService;
  /** Extra origins (for example the Vercel site) allowed to call the API and open the WebSocket. */
  allowedOrigins?: string[];
  /** Trust X-Forwarded-For from a reverse proxy such as Caddy. */
  trustProxy?: boolean;
  /** Simultaneous WebSocket connections allowed per IP. */
  maxConnsPerIp?: number;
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
  const hub = new Hub({ ...opts, authenticate: opts.auth ? (t) => opts.auth!.verify(t) : undefined });
  const allowedOrigins = opts.allowedOrigins ?? [];
  const trustProxy = opts.trustProxy ?? false;
  const api = createApi({ auth: opts.auth ?? null, allowedOrigins, trustProxy });
  const connsPerIp = new Map<string, number>();
  const maxConns = opts.maxConnsPerIp ?? 20;
  // The client may be served from another origin, so its API and socket must be allowed by CSP.
  const connectSrc = ["'self'", ...allowedOrigins, ...allowedOrigins.map((o) => o.replace(/^http/, 'ws'))].join(' ');
  const SECURITY_HEADERS = {
    'content-security-policy': `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src ${connectSrc}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'cross-origin-opener-policy': 'same-origin',
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    res.setHeader('x-content-type-options', 'nosniff');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    try {
      if (await api.handle(req, res)) return;
    } catch (err) {
      opts.log?.(`api error: ${(err as Error).stack}`);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      return void res.end('{"error":"SERVER_ERROR"}');
    }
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
    };
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') return void socket.destroy();
    if (!originAllowed(req, allowedOrigins)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return void socket.destroy();
    }
    const ip = clientIp(req, trustProxy);
    const n = connsPerIp.get(ip) ?? 0;
    if (n >= maxConns) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      return void socket.destroy();
    }
    connsPerIp.set(ip, n + 1);
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('close', () => {
        const left = (connsPerIp.get(ip) ?? 1) - 1;
        if (left <= 0) connsPerIp.delete(ip);
        else connsPerIp.set(ip, left);
      });
      hub.attach(ws);
    });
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
            api.stop();
            wss.close();
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}
