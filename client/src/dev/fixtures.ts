/**
 * Dev only: table states built with the real engine, for screenshots. Loaded from main.tsx when the
 * URL has ?fixture=NAME and the app runs under `vite` (never in a production build).
 * Optional: &n=players (2..8), &hand=cards in your hand, &opp=cards per opponent.
 */
import { createGame, viewFor } from '@shared/engine';
import { DEFAULT_SETTINGS } from '@shared/constants';
import { SUITS } from '@shared/cards';
import { mulberry32 } from '@shared/rng';
import type { Card, GameState, LogEntry, PlayerView, RoundResult } from '@shared/types';
import { CHANGED_MS, devLoad, showToast, type Store } from '../store';

const NOW = Date.now();
const NAMES = ['You', 'Ana', 'Bia', 'Caio', 'Davi', 'Edu', 'Fabi', 'Gui'];
const SCORES = [22, 31, 14, 47, 28, 9, 36, 19];

function c(code: string): Card {
  const suit = code.slice(-1) as Card['suit'];
  const r = code.slice(0, -1);
  const rank = r === 'A' ? 1 : r === 'J' ? 11 : r === 'Q' ? 12 : r === 'K' ? 13 : Number(r);
  return { id: SUITS.indexOf(suit) * 13 + rank - 1, rank, suit };
}

interface Opts {
  n: number;
  hand: number;
  opp: number;
}

function base(o: Opts): GameState {
  const ids = NAMES.slice(0, o.n).map((_, i) => `p${i}`);
  const s = structuredClone(createGame({ ...DEFAULT_SETTINGS, maxPlayers: 8, turnTimeoutSeconds: 30 }, ids, mulberry32(7)));
  s.round = 3;
  s.phase = 'AWAIT_ACTION';
  s.activeId = 'p0';
  s.firstId = 'p0';
  const pool = ['5D', '9S', 'JC', '3H', '2S', '6C', '10D', 'AS', '4H', '8C', 'QD', '7S', 'KH', '3C', '9D', 'AH', '6S', '2D', 'JH', '5C', '8S', '4D', '10C', 'KS', '7D', 'QC', '9H', '2C', '6H', 'AD', '3S', '5H', '10H', '4C', '8D', 'JS', 'KD', 'QH', '7C', '6D', '2H', '9C', 'AC', '5S', '10S', '3D', '8H', 'JD'];
  let k = 0;
  s.players.forEach((p, i) => {
    p.score = SCORES[i]!;
    p.peek = { slots: [0, 1], atMs: 0 };
    const count = i === 0 ? o.hand : o.opp;
    p.slots = Array.from({ length: count }, () => ({ card: c(pool[k++ % pool.length]!), version: 1 }));
  });
  s.deck = Array.from({ length: 29 }, (_, i) => c(pool[(k + i) % pool.length]!));
  s.discard = [c('7H')];
  s.log = [];
  return s;
}

const log = (s: GameState, e: Omit<LogEntry, 'seq'>) => s.log.push({ seq: ++s.logSeq, ...e });

type Fixture = (o: Opts) => { s: GameState; patch?: Partial<Store>; after?: () => void; prevVersions?: [string, number][] };

const F: Record<string, Fixture> = {
  turn: (o) => {
    const s = base(o);
    log(s, { code: 'swapped', a: `p${o.n - 1}`, card: c('7H') });
    return { s, prevVersions: [[`p${o.n - 1}:1`, 0]] };
  },
  first: (o) => {
    const s = base(o);
    s.discard = [];
    return { s };
  },
  pick: (o) => {
    const s = base(o);
    s.phase = 'INITIAL_PEEK';
    s.discard = [];
    s.players.forEach((p, i) => (p.peek = i === 0 || i === 3 || i === 5 ? null : p.peek));
    return { s };
  },
  memorize: (o) => {
    const s = base(o);
    s.phase = 'INITIAL_PEEK';
    s.discard = [];
    s.players.forEach((p, i) => (p.peek = i === 3 || i === 5 ? null : p.peek));
    s.players[0]!.slots[2]!.card = c('4C');
    s.players[0]!.slots[3]!.card = c('8S');
    return {
      s,
      patch: {
        peek: { refs: [{ playerId: 'p0', slot: 2 }, { playerId: 'p0', slot: 3 }], cards: [c('4C'), c('8S')], startedAt: Date.now() - 2000, durationMs: 60_000, initial: true },
      },
    };
  },
  waiting: (o) => {
    const s = base(o);
    s.phase = 'INITIAL_PEEK';
    s.discard = [];
    s.players.forEach((p, i) => (p.peek = i === 3 || i === 5 ? null : p.peek));
    return { s };
  },
  drawn: (o) => {
    const s = base(o);
    s.phase = 'HOLDING_DRAWN';
    s.held = c('4C');
    return { s };
  },
  drawnPower: (o) => {
    const s = base(o);
    s.phase = 'HOLDING_DRAWN';
    s.held = c('QS');
    return { s };
  },
  watching: (o) => {
    const s = base(o);
    s.phase = 'HOLDING_DRAWN';
    s.activeId = `p${Math.min(4, o.n - 1)}`;
    s.held = c('4C');
    log(s, { code: 'drew', a: s.activeId });
    return { s };
  },
  lookQ: (o) => {
    const s = base(o);
    s.phase = 'POWER_PENDING';
    s.discard = [c('7H'), c('QS')];
    s.power = { kind: 'Q', stage: 'look', looked: [] };
    return { s };
  },
  lookK: (o) => {
    const s = base(o);
    s.phase = 'POWER_PENDING';
    s.discard = [c('7H'), c('KC')];
    s.power = { kind: 'K', stage: 'look', looked: [] };
    return { s };
  },
  queenSee: (o) => {
    const s = base(o);
    s.discard = [c('7H'), c('QS')];
    s.activeId = 'p1';
    const ref = { playerId: `p${Math.min(3, o.n - 1)}`, slot: 1 };
    log(s, { code: 'looked', a: 'p0', b: ref.playerId });
    return { s, patch: { peek: { refs: [ref], cards: [c('2D')], startedAt: Date.now() - 2000, durationMs: 60_000, initial: false } } };
  },
  kingSwap: (o) => {
    const s = base(o);
    s.phase = 'POWER_PENDING';
    s.discard = [c('7H'), c('KC')];
    const a = { playerId: `p${Math.min(4, o.n - 1)}`, slot: 0 };
    const b = { playerId: 'p1', slot: 3 };
    s.power = { kind: 'K', stage: 'swap', looked: [{ ref: a, version: 1 }, { ref: b, version: 1 }] };
    return { s, patch: { peek: { refs: [a, b], cards: [c('AH'), c('KD')], startedAt: Date.now() - 2000, durationMs: 60_000, initial: false } } };
  },
  give: (o) => {
    const s = base(o);
    s.discard = [c('7H'), c('7S')];
    s.activeId = 'p1';
    const recv = `p${Math.min(4, o.n - 1)}`;
    s.players.find((p) => p.id === recv)!.slots[2]!.card = null;
    s.pendingGives = [{ id: 1, giver: 'p0', receiver: recv, slot: 2, deadlineMs: NOW + 600_000 }];
    log(s, { code: 'jumpOk', a: 'p0', b: recv, card: c('7S'), ok: true });
    return { s };
  },
  wrong: (o) => {
    const s = base(o);
    s.activeId = 'p1';
    const tgt = `p${Math.min(3, o.n - 1)}`;
    s.players.find((p) => p.id === tgt)!.slots[0]!.card = c('9C');
    s.reveals = [{ ref: { playerId: tgt, slot: 0 }, cardId: c('9C').id, untilMs: NOW + 600_000 }];
    s.players[0]!.slots.push({ card: c('KS'), version: 1 });
    log(s, { code: 'jumpWrong', a: 'p0', b: tgt, card: c('9C'), ok: false });
    log(s, { code: 'penalty', a: 'p0' });
    return {
      s,
      prevVersions: [[`p0:${o.hand}`, -1]],
      patch: { flash: { ref: { playerId: tgt, slot: 0 }, ok: false, until: Date.now() + 600_000, actor: 'p0' } },
      after: () => showToast({ kind: 'cost', key: 'toast.wrongJump' }),
    };
  },
  lastCall: (o) => {
    const s = base(o);
    s.phase = 'LAST_CALL';
    s.stopCaller = `p${Math.min(3, o.n - 1)}`;
    s.lastCallUntilMs = NOW + 600_000;
    s.settings.finalJumpSeconds = 900;
    return { s };
  },
  lastCallGive: (o) => {
    const s = base(o);
    s.phase = 'LAST_CALL';
    s.stopCaller = `p${Math.min(3, o.n - 1)}`;
    s.lastCallUntilMs = NOW - 1000;
    s.discard = [c('7H'), c('7S')];
    const recv = `p${Math.min(4, o.n - 1)}`;
    s.players.find((p) => p.id === recv)!.slots[2]!.card = null;
    s.pendingGives = [{ id: 1, giver: 'p1', receiver: recv, slot: 2, deadlineMs: NOW + 600_000 }];
    return { s };
  },
  final: (o) => {
    const s = base(o);
    s.phase = 'FINAL_TURNS';
    s.stopCaller = `p${Math.min(3, o.n - 1)}`;
    return { s };
  },
  showdown: (o) => {
    const s = base(o);
    s.phase = 'ROUND_END';
    s.stopCaller = `p${Math.min(3, o.n - 1)}`;
    const totals: Record<string, number> = {};
    const hands: RoundResult['hands'] = {};
    s.players.forEach((p, i) => {
      totals[p.id] = [8, 23, 14, 6, 31, 22, 12, 17][i]!;
      hands[p.id] = p.slots.map((x) => x.card);
      p.acked = i % 2 === 1;
    });
    s.lastRound = { round: 3, totals, winners: [s.stopCaller], hands, stopCaller: s.stopCaller, newlyLost: [] };
    return { s };
  },
  lost: (o) => {
    const { s } = F.showdown!(o);
    s.settings.continueAfterLoss = true;
    const out = s.players[4 % o.n]!;
    out.score = 61;
    out.lostAtRound = 3;
    s.lastRound!.newlyLost = [out.id];
    s.firstLossRound = 3;
    return { s };
  },
  over: (o) => {
    const s = base(o);
    s.phase = 'GAME_END';
    s.players[4 % o.n]!.lostAtRound = 3;
    s.players[4 % o.n]!.score = 61;
    return { s };
  },
  swappedYou: (o) => {
    const s = base(o);
    s.activeId = `p${Math.min(5, o.n - 1)}`;
    log(s, { code: 'powerSwapped', a: 'p4', b: 'p0', c: 'p3' });
    return {
      s,
      prevVersions: [
        ['p0:1', 0],
        [`p${Math.min(3, o.n - 1)}:1`, 0],
      ],
      after: () => showToast({ kind: 'about', key: 'toast.swappedYours', params: { a: 'p4', b: `p${Math.min(3, o.n - 1)}`, n: 2, m: 2 } }),
    };
  },
};

export function loadFixture(params: URLSearchParams) {
  const name = params.get('fixture') ?? 'turn';
  const o: Opts = { n: Number(params.get('n') ?? 6), hand: Number(params.get('hand') ?? 4), opp: Number(params.get('opp') ?? 4) };
  const fx = (F[name] ?? F.turn!)(o);
  // ?timer=24: a 30 s turn timer with 24 s left, as a server with turn deadlines sends it.
  const left = params.get('timer');
  if (left) fx.s.settings.turnTimeoutSeconds = 30;
  const view: PlayerView = { ...viewFor(fx.s, 'p0', NOW), turnDeadlineMs: left ? Date.now() + Number(left) * 1000 : null };
  // Slots that "just changed" get the outline, as if a previous view had an older version.
  const changed: Store['changed'] = {};
  for (const [k] of fx.prevVersions ?? []) changed[k] = { until: Date.now() + (params.has('still') ? 600_000 : CHANGED_MS), swap: true };
  devLoad?.({
    status: params.get('net') === 'off' ? 'reconnecting' : 'open',
    everOpen: true,
    authRequired: false,
    playerId: 'p0',
    code: 'KPTR',
    hostId: params.get('host') === '0' ? 'p1' : 'p0',
    started: true,
    settings: fx.s.settings,
    players: fx.s.players.map((p, i) => ({ id: p.id, name: NAMES[i]!, connected: !(params.get('offline') === p.id) })),
    view,
    offsetMs: 0,
    changed,
    lastRound: fx.s.lastRound,
    ...fx.patch,
  });
  fx.after?.();
  // ?err=CODE shows the toast an error from the server would.
  const err = params.get('err');
  if (err) showToast(err.startsWith('toast.') ? { kind: 'cost', key: err } : { kind: err === 'RATE_LIMIT' || err === 'STALE' ? 'neutral' : 'cost', key: `err.${err}` });
}
