/** The three server changes of the redesign: turn deadline in views, "Too slow" for the jumper, timeouts logged apart from host skips. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startApp, type RunningApp } from '../server/app';
import { mulberry32 } from '@shared/rng';
import { parseClientMsg } from '@shared/protocol';
import { viewFor } from '@shared/engine';
import type { PlayerView } from '@shared/types';
import type { ServerMsg } from '@shared/protocol';
import { act, setup, T0 } from './helpers';

class Client {
  ws!: WebSocket;
  view: PlayerView | null = null;
  views: PlayerView[] = [];
  playerId = '';
  token = '';
  code = '';
  errors: string[] = [];
  constructor(private port: number) {}
  open(): Promise<void> {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws`);
      this.ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        if (m.type === 'hello') [this.token, this.playerId] = [m.token, m.playerId];
        else if (m.type === 'room') this.code = m.code;
        else if (m.type === 'view') {
          this.view = m.view;
          this.views.push(m.view);
        } else if (m.type === 'error') this.errors.push(m.code);
      });
      this.ws.on('open', () => res());
      this.ws.on('error', rej);
    });
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
}

const until = async (cond: () => boolean, ms = 8000) => {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error('timeout waiting for condition');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('server changes', () => {
  let app: RunningApp;
  beforeAll(async () => {
    app = await startApp({ port: 0, host: '127.0.0.1', rng: mulberry32(11) });
  });
  afterAll(() => app.close());

  /** Two players in a room, game started and both initial peeks done, so the first turn is on. */
  async function twoPlaying(turnTimeoutSeconds: number | null) {
    const [a, b] = [new Client(app.port), new Client(app.port)];
    await a.open();
    a.send({ type: 'createRoom', name: 'Ana' });
    await until(() => !!a.code);
    await b.open();
    b.send({ type: 'joinRoom', code: a.code, name: 'Bia' });
    await until(() => !!b.playerId);
    a.send({ type: 'setSettings', settings: { peekSeconds: 1, turnTimeoutSeconds } });
    a.send({ type: 'startGame' });
    await until(() => !!a.view && !!b.view);
    return { a, b, game: () => app.hub.rooms.get(a.code)!.game! };
  }
  const peekBoth = async (a: Client, b: Client) => {
    for (const cl of [a, b]) cl.send({ type: 'action', action: { type: 'peekInitial', slots: [0, 1] } });
    await until(() => a.view?.phase === 'AWAIT_ACTION' && b.view?.phase === 'AWAIT_ACTION', 6000);
  };

  it('views carry the turn deadline from the very first view of a turn, and on rejoin', async () => {
    const { a, b } = await twoPlaying(30);
    expect(a.view!.turnDeadlineMs).toBeNull(); // no turn during the initial peek
    a.views = [];
    const before = Date.now();
    await peekBoth(a, b);
    const first = a.views.find((v) => v.phase === 'AWAIT_ACTION')!;
    expect(first.turnDeadlineMs).not.toBeNull();
    expect(first.turnDeadlineMs! - before).toBeGreaterThan(29_000);
    expect(first.turnDeadlineMs! - Date.now()).toBeLessThanOrEqual(30_000);
    // Same deadline after a reconnect.
    b.ws.close();
    const b2 = new Client(app.port);
    await b2.open();
    b2.send({ type: 'rejoin', token: b.token });
    await until(() => !!b2.view);
    expect(b2.view!.turnDeadlineMs).toBe(first.turnDeadlineMs);
    a.ws.close();
    b2.ws.close();
  });

  it('views have no deadline without a turn timer', async () => {
    const { a, b } = await twoPlaying(null);
    await peekBoth(a, b);
    expect(a.view!.turnDeadlineMs).toBeNull();
    a.ws.close();
    b.ws.close();
  });

  it('a timed out turn is logged as timedOut, a host skip as skipped', async () => {
    const { a, b, game } = await twoPlaying(10);
    game().settings.turnTimeoutSeconds = 1; // shorter than the lobby allows, to keep the test quick
    await peekBoth(a, b);
    const firstActive = a.view!.activeId;
    await until(() => a.view!.activeId !== firstActive, 4000);
    expect(a.view!.log.some((e) => e.code === 'timedOut' && e.a === firstActive)).toBe(true);
    expect(a.view!.log.some((e) => e.code === 'skipped')).toBe(false);
    // The next turn has a new deadline.
    expect(a.view!.turnDeadlineMs).not.toBeNull();
    a.send({ type: 'host', cmd: 'skipTurn' });
    await until(() => a.view!.log.some((e) => e.code === 'skipped'));
    a.ws.close();
    b.ws.close();
  });

  it('a stale jump is reported to the jumper only, with no penalty', async () => {
    const { a, b, game } = await twoPlaying(null);
    await peekBoth(a, b);
    const g = game();
    g.discard = [g.deck.pop()!]; // a card on the pile, so jumping is open
    const target = g.players.find((p) => p.id === a.playerId)!.slots[0]!;
    const cardsBefore = b.view!.players.find((p) => p.id === b.playerId)!.cardCount;
    b.errors = [];
    a.errors = [];
    // The target changed since b saw it: b's expected version is old.
    b.send({ type: 'action', action: { type: 'jump', target: { playerId: a.playerId, slot: 0 }, expectedVersion: target.version + 5 } });
    await until(() => b.errors.includes('STALE'));
    await new Promise((r) => setTimeout(r, 100));
    expect(a.errors).not.toContain('STALE');
    expect(b.view!.players.find((p) => p.id === b.playerId)!.cardCount).toBe(cardsBefore);
    a.ws.close();
    b.ws.close();
  });
});

describe('server only actions', () => {
  it('clients cannot send skipTurn, with or without timedOut', () => {
    expect(parseClientMsg({ type: 'action', action: { type: 'skipTurn' } })).toBeNull();
    expect(parseClientMsg({ type: 'action', action: { type: 'skipTurn', timedOut: true } })).toBeNull();
  });
  it('the engine logs timedOut or skipped and leaves turnDeadlineMs to the server', () => {
    let s = setup(3);
    s = act(s, '', { type: 'skipTurn', timedOut: true }).state;
    expect(s.log.at(-1)).toMatchObject({ code: 'timedOut', a: 'p0' });
    s = act(s, '', { type: 'skipTurn' }).state;
    expect(s.log.at(-1)).toMatchObject({ code: 'skipped', a: 'p1' });
    expect(viewFor(s, 'p0', T0).turnDeadlineMs).toBeNull();
  });
});
