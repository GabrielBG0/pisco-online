import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startApp, type RunningApp } from '../server/app';
import { botAction } from '@shared/bot';
import { mulberry32 } from '@shared/rng';
import type { PlayerView } from '@shared/types';
import type { ServerMsg } from '@shared/protocol';

class Client {
  ws!: WebSocket;
  view: PlayerView | null = null;
  playerId = '';
  token = '';
  code = '';
  hostId = '';
  peeks = 0;
  errors: string[] = [];
  constructor(private port: number) {}
  open(): Promise<void> {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws`);
      this.ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        if (m.type === 'hello') [this.token, this.playerId] = [m.token, m.playerId];
        else if (m.type === 'room') [this.code, this.hostId] = [m.code, m.hostId];
        else if (m.type === 'view') this.view = m.view;
        else if (m.type === 'peek') this.peeks++;
        else if (m.type === 'error') this.errors.push(m.code);
      });
      this.ws.on('open', () => res());
      this.ws.on('error', rej);
    });
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
}

const until = async (cond: () => boolean, ms = 15000) => {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error('timeout waiting for condition');
    await new Promise((r) => setTimeout(r, 15));
  }
};

describe('integration', () => {
  let app: RunningApp;
  beforeAll(async () => {
    app = await startApp({ port: 0, host: '127.0.0.1', rng: mulberry32(7) });
  });
  afterAll(() => app.close());

  it('plays a round with 3 clients including a disconnect and rejoin', async () => {
    const [a, b, c] = [new Client(app.port), new Client(app.port), new Client(app.port)];
    await a.open();
    a.send({ type: 'createRoom', name: 'Ana' });
    await until(() => !!a.code);
    for (const [cl, name] of [[b, 'Bia'], [c, 'Caio']] as const) {
      await cl.open();
      cl.send({ type: 'joinRoom', code: a.code.toLowerCase(), name });
      await until(() => !!cl.playerId);
    }
    // Non host cannot start, invalid input is rejected.
    b.send({ type: 'startGame' });
    b.send({ type: 'action', action: { type: 'tick' } });
    await until(() => b.errors.includes('NOT_HOST') && b.errors.includes('BAD_MESSAGE'));
    a.send({ type: 'setSettings', settings: { peekSeconds: 1, finalJumpSeconds: 2 } });
    a.send({ type: 'startGame' });
    await until(() => !!a.view && !!b.view && !!c.view);
    expect(a.view!.phase).toBe('INITIAL_PEEK');

    // Everyone peeks (private peek event only to the peeker), then play starts.
    for (const cl of [a, b, c]) cl.send({ type: 'action', action: { type: 'peekInitial', slots: [0, 3] } });
    await until(() => a.peeks === 1 && b.peeks === 1 && c.peeks === 1);
    await until(() => a.view!.phase === 'AWAIT_ACTION');
    // No client view ever contains a face up card of its own hand.
    expect(a.view!.players.find((p) => p.id === a.playerId)!.slots.every((s) => s.state === 'down')).toBe(true);

    const rng = mulberry32(99);
    const clients = [a, b, c];
    let dropped = false;
    let rejoined: Client | null = null;
    const deadline = Date.now() + 25000;
    let ended = false;
    while (Date.now() < deadline && !ended) {
      for (let i = 0; i < clients.length; i++) {
        const cl = clients[i]!;
        if (!cl.view || cl.ws.readyState !== WebSocket.OPEN) continue;
        const act = botAction(cl.view, rng, Date.now(), { stopChance: 0.15 });
        if (act && act.type !== 'ackRound') cl.send({ type: 'action', action: act });
        if (!dropped && cl === b && cl.view.round === 1 && cl.view.discardCount > 2) {
          dropped = true;
          const { token, playerId } = b;
          b.ws.close();
          const b2 = new Client(app.port);
          await b2.open();
          b2.send({ type: 'rejoin', token });
          await until(() => !!b2.view);
          expect(b2.playerId).toBe(playerId);
          expect(b2.view!.you).toBe(playerId);
          clients[i] = b2;
          rejoined = b2;
        }
      }
      ended = clients.every((cl) => cl.view && ['ROUND_END', 'GAME_END'].includes(cl.view.phase));
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(dropped).toBe(true);
    expect(rejoined).not.toBeNull();
    expect(ended).toBe(true);
    // Showdown: every card is revealed to every client and totals agree.
    const lr = a.view!.lastRound!;
    expect(Object.keys(lr.totals)).toHaveLength(3);
    expect(rejoined!.view!.lastRound!.totals).toEqual(lr.totals);
    expect(a.view!.players.flatMap((p) => p.slots).every((s) => s.state !== 'down')).toBe(true);
    clients.forEach((cl) => cl.ws.close());
  }, 40000);

  it('ends the last call on time even after a wrong jump', async () => {
    const [a, b] = [new Client(app.port), new Client(app.port)];
    await a.open();
    a.send({ type: 'createRoom', name: 'Ana' });
    await until(() => !!a.code);
    await b.open();
    b.send({ type: 'joinRoom', code: a.code, name: 'Bia' });
    await until(() => !!b.playerId);
    a.send({ type: 'startGame' });
    await until(() => !!a.view);
    // Skip straight to the last call, with a pile to jump on and a reveal that outlives it.
    const g = app.hub.rooms.get(a.code)!.game!;
    g.phase = 'LAST_CALL';
    g.discard = [g.deck.pop()!];
    g.players[0]!.slots[0]!.card = g.deck.splice(g.deck.findIndex((x) => x.rank !== g.discard[0]!.rank), 1)[0]!;
    g.lastCallUntilMs = Date.now() + 4000;
    a.send({ type: 'action', action: { type: 'jump', target: { playerId: a.playerId, slot: 0 }, expectedVersion: 0 } });
    await until(() => a.view!.phase === 'ROUND_END', 8000);
    a.ws.close();
    b.ws.close();
  }, 15000);

  it('rejects a bad token and unknown rooms', async () => {
    const x = new Client(app.port);
    await x.open();
    x.send({ type: 'rejoin', token: 'nope' });
    x.send({ type: 'joinRoom', code: 'ZZZZ', name: 'X' });
    await until(() => x.errors.includes('BAD_TOKEN') && x.errors.includes('ROOM_NOT_FOUND'));
    x.ws.close();
  });
});
