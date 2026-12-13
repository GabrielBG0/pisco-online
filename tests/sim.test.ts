import { describe, expect, it } from 'vitest';
import { applyAction, createGame, viewFor } from '@shared/engine';
import { botAction } from '@shared/bot';
import { mulberry32 } from '@shared/rng';
import { DEFAULT_SETTINGS } from '@shared/constants';
import type { Action, GameEvent, GameState, PlayerView } from '@shared/types';

const GAMES = Number(process.env.SIM_GAMES ?? 5000);

/** Every card must exist exactly once across deck, discard, hands and the held card. */
function checkConservation(s: GameState) {
  const ids: number[] = [...s.deck.map((x) => x.id), ...s.discard.map((x) => x.id)];
  for (const p of s.players) for (const sl of p.slots) if (sl.card) ids.push(sl.card.id);
  if (s.held) ids.push(s.held.id);
  if (ids.length !== 52) throw new Error(`card count ${ids.length}`);
  const set = new Set(ids);
  if (set.size !== 52) throw new Error('duplicate card');
  for (const id of set) if (id < 0 || id > 51) throw new Error('bad id');
}

function collectCards(x: unknown, out: { id: number }[] = []) {
  if (Array.isArray(x)) x.forEach((y) => collectCards(y, out));
  else if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    if (typeof o.rank === 'number' && typeof o.suit === 'string' && typeof o.id === 'number') out.push({ id: o.id });
    else Object.values(o).forEach((y) => collectCards(y, out));
  }
  return out;
}

/** Asserts a view contains no card the viewer is not currently allowed to know. */
function checkView(v: PlayerView, s: GameState, publicSeen: Set<number>) {
  const showdown = v.phase === 'ROUND_END' || v.phase === 'GAME_END';
  const allowed = new Set<number>();
  if (v.discardTop) allowed.add(v.discardTop.id);
  if (v.held) {
    if (v.you !== s.activeId) throw new Error('held card shown to non active player');
    allowed.add(v.held.id);
  }
  for (const r of v.reveals) allowed.add(r.card.id);
  if (showdown) {
    for (const p of s.players) for (const sl of p.slots) if (sl.card) allowed.add(sl.card.id);
    if (v.lastRound) for (const h of Object.values(v.lastRound.hands)) for (const cd of h) if (cd) allowed.add(cd.id);
  }
  for (const e of v.log) if (e.card) {
    if (!publicSeen.has(e.card.id)) throw new Error('log leaks a card never public');
    allowed.add(e.card.id);
  }
  for (const c of collectCards(v)) if (!allowed.has(c.id)) throw new Error(`view leaks card ${c.id} to ${v.you} in ${v.phase}`);
  for (const p of v.players) for (const sl of p.slots) {
    if (sl.state === 'up' && !sl.card) throw new Error('up without card');
    if (sl.state !== 'up' && sl.card) throw new Error('card on a non up slot');
    if (sl.state === 'up' && !showdown && !v.reveals.some((r) => r.card.id === sl.card!.id)) throw new Error('unrevealed up slot');
  }
  // Power looked refs carry no values.
  if (v.power && v.you !== s.activeId && v.power.looked.length) throw new Error('power refs leaked');
}

describe('simulation', () => {
  it(`plays ${GAMES} random legal games keeping all invariants`, () => {
    let totalActions = 0;
    let jumpsOk = 0;
    let jumpsBad = 0;
    let reshuffles = 0;
    let rounds = 0;
    let gives = 0;
    for (let seed = 1; seed <= GAMES; seed++) {
      const r = mulberry32(seed);
      const n = 2 + Math.floor(r() * 7);
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const continueMode = r() < 0.3;
      const lazy = r() < 0.08; // bots almost never stop: exercises deck exhaustion
      const settings = {
        ...DEFAULT_SETTINGS,
        loseThreshold: 15 + Math.floor(r() * 46),
        continueAfterLoss: continueMode,
        maxRounds: r() < 0.3 ? 1 + Math.floor(r() * 3) : null,
        finalJumpSeconds: 2 + Math.floor(r() * 4),
        peekSeconds: 1 + Math.floor(r() * 5),
        giveSeconds: 3 + Math.floor(r() * 8),
      };
      let s = createGame(settings, ids, r);
      checkConservation(s);
      const publicSeen = new Set<number>(s.discard.map((x) => x.id));
      const slotLen = new Map<string, number>();
      let now = 1000;
      let lastRound = s.round;
      let steps = 0;
      const limit = lazy ? 1500 : 6000;

      const apply = (pid: string, a: Action) => {
        const prevDeck = s.deck.length;
        const res = applyAction(s, pid, a, now, r);
        if (res.error) {
          expect(res.state).toBe(s);
          return res.error;
        }
        const events: GameEvent[] = res.events;
        s = res.state;
        totalActions++;
        for (const e of events) {
          if (e.type === 'peek' && !ids.includes(e.to)) throw new Error('peek to unknown');
          if (e.type === 'jumpResult') e.ok ? jumpsOk++ : jumpsBad++;
          if (e.type === 'log' && e.entry.code === 'gave') gives++;
        }
        if (s.deck.length > prevDeck && a.type !== 'forceNextRound' && a.type !== 'ackRound') reshuffles++;
        checkConservation(s);
        for (const x of s.discard) publicSeen.add(x.id);
        for (const rv of s.reveals) publicSeen.add(rv.cardId);
        if (s.round !== lastRound) {
          lastRound = s.round;
          slotLen.clear();
          rounds++;
        }
        for (const p of s.players) {
          const before = slotLen.get(p.id) ?? 0;
          if (p.slots.length < before) throw new Error('slots renumbered / shrank');
          slotLen.set(p.id, p.slots.length);
        }
        // Views: the actor, a random other player, and everyone at round boundaries.
        const viewers = s.phase === 'ROUND_END' || s.phase === 'GAME_END' ? ids : [s.activeId, ids[Math.floor(r() * n)]!];
        for (const id of viewers) checkView(viewFor(s, id, now), s, publicSeen);
        return undefined;
      };

      while (s.phase !== 'GAME_END' && steps++ < limit) {
        now += Math.floor(r() * 1200);
        if (s.phase === 'INITIAL_PEEK') {
          const missing = s.players.filter((p) => !p.peek);
          if (missing.length) {
            const a = botAction(viewFor(s, missing[0]!.id, now), r, now);
            apply(missing[0]!.id, a!);
          } else {
            now += settings.peekSeconds * 1000;
            apply('', { type: 'tick' });
          }
          continue;
        }
        if (s.phase === 'ROUND_END') {
          if (continueMode && s.round >= 4) apply('', { type: 'endGame' });
          else if (r() < 0.2) apply('', { type: 'forceNextRound' });
          else for (const p of s.players) if (!p.acked && s.phase === 'ROUND_END') apply(p.id, { type: 'ackRound' });
          continue;
        }
        // Gives: players answer, or the server picks after the deadline.
        const due = s.pendingGives[0];
        if (due && (now >= due.deadlineMs || r() < 0.5)) {
          const giver = s.players.find((p) => p.id === due.giver)!;
          const occ = giver.slots.map((x, i) => (x.card ? i : -1)).filter((i) => i >= 0);
          apply(due.giver, { type: 'giveCard', slot: occ[Math.floor(r() * occ.length)]! });
          continue;
        }
        // Jump attempts by random players: correct, wrong or stale.
        if (r() < 0.3 && s.discard.length) {
          const jumper = ids[Math.floor(r() * n)]!;
          const topRank = s.discard[s.discard.length - 1]!.rank;
          const all: { playerId: string; slot: number; version: number; rank: number }[] = [];
          for (const p of s.players) p.slots.forEach((sl, i) => sl.card && all.push({ playerId: p.id, slot: i, version: sl.version, rank: sl.card.rank }));
          const matching = all.filter((x) => x.rank === topRank);
          const pool = matching.length && r() < 0.7 ? matching : all;
          if (pool.length) {
            const t = pool[Math.floor(r() * pool.length)]!;
            const stale = r() < 0.1;
            apply(jumper, { type: 'jump', target: { playerId: t.playerId, slot: t.slot }, expectedVersion: stale ? t.version + 1 : t.version });
            continue;
          }
        }
        if (s.phase === 'LAST_CALL' && !s.pendingGives.length) {
          now = Math.max(now, s.lastCallUntilMs!);
          apply('', { type: 'tick' });
          continue;
        }
        if (r() < 0.02) {
          apply('', { type: 'skipTurn' });
          continue;
        }
        const active = s.activeId;
        const a = botAction(viewFor(s, active, now), r, now, { stopChance: lazy ? 0.002 : 0.06 });
        if (a) {
          const err = apply(active, a);
          if (err) throw new Error(`bot action rejected: ${a.type} ${err.code} ${err.message}`);
        }
      }
      if (!lazy) expect(s.phase, `seed ${seed} did not finish`).toBe('GAME_END');
    }
    // Make sure the simulation really exercised the interesting paths.
    console.log({ GAMES, totalActions, jumpsOk, jumpsBad, reshuffles, rounds, gives });
    expect(jumpsOk).toBeGreaterThan(100);
    expect(jumpsBad).toBeGreaterThan(100);
    expect(gives).toBeGreaterThan(50);
    expect(reshuffles).toBeGreaterThan(5);
  });
});
