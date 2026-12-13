/**
 * Headless bot client for smoke testing a running server.
 * Usage: npm run bot -- ws://localhost:3000/ws ABCD BotName
 * Joins the room and plays random legal moves from its own view until the game ends.
 */
import WebSocket from 'ws';
import { botAction } from '../shared/bot';
import type { PlayerView } from '../shared/types';

const [url = 'ws://localhost:3000/ws', code = '', name = 'Bot'] = process.argv.slice(2);
const ws = new WebSocket(url);
let view: PlayerView | null = null;
const send = (m: unknown) => ws.send(JSON.stringify(m));
ws.on('open', () => send({ type: 'joinRoom', code, name }));
ws.on('message', (d) => {
  const m = JSON.parse(d.toString());
  if (m.type === 'view') view = m.view;
  if (m.type === 'error') console.log('error', m.code, m.message);
});
setInterval(() => {
  if (!view) return;
  const a = botAction(view, Math.random, Date.now());
  if (a) send({ type: 'action', action: a });
}, 700);
setInterval(() => send({ type: 'ping' }), 15000);
