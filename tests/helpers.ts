import { applyAction, createGame } from '@shared/engine';
import { DEFAULT_SETTINGS } from '@shared/constants';
import { SUITS } from '@shared/cards';
import { mulberry32 } from '@shared/rng';
import type { Action, ActionError, Card, GameEvent, GameState, Settings } from '@shared/types';

export const T0 = 1_000_000;
export const rng = mulberry32(42);

/** Card shorthand: '7H', '10S', 'KD', 'AC'. */
export function c(code: string): Card {
  const suit = code.slice(-1) as Card['suit'];
  const r = code.slice(0, -1);
  const rank = r === 'A' ? 1 : r === 'J' ? 11 : r === 'Q' ? 12 : r === 'K' ? 13 : Number(r);
  return { id: SUITS.indexOf(suit) * 13 + rank - 1, rank, suit };
}

export interface Rig {
  hands?: Record<string, (string | null)[]>;
  deck?: string[]; // top is the LAST element, like the engine
  discard?: string[]; // top is the LAST element
  active?: string;
  phase?: GameState['phase'];
}

/** Returns a state in AWAIT_ACTION with deterministic cards and an already closed draw gate. */
export function setup(n = 3, settings: Partial<Settings> = {}, rig: Rig = {}): GameState {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  let s = createGame({ ...DEFAULT_SETTINGS, ...settings }, ids, rng);
  s = structuredClone(s);
  s.firstId = 'p0';
  s.activeId = 'p0';
  s.phase = 'AWAIT_ACTION';
  for (const p of s.players) p.peek = { slots: [0, 1], atMs: 0 };
  // Default hands: distinct low cards, easy to reason about.
  const defaults = ['2C', '3C', '4C', '5C'];
  s.players.forEach((p, i) => {
    const h = rig.hands?.[p.id] ?? defaults.map((x) => x.replace('C', ['C', 'D', 'H', 'S', 'C', 'D', 'H', 'S'][i]!));
    p.slots = h.map((x) => ({ card: x ? c(x) : null, version: 0 }));
  });
  s.deck = (rig.deck ?? ['9S', '9H', '9D', '9C', '10S', '10H']).map(c);
  s.discard = (rig.discard ?? ['6S']).map(c);
  s.jump = { openedAtMs: 0, topRank: s.discard[s.discard.length - 1]!.rank };
  if (rig.active) s.activeId = rig.active;
  if (rig.phase) s.phase = rig.phase;
  return s;
}

export interface Step {
  state: GameState;
  events: GameEvent[];
  error?: ActionError;
}

/** Applies an action and throws if it errors. */
export function act(s: GameState, pid: string, a: Action, now = T0): Step {
  const r = applyAction(s, pid, a, now, rng);
  if (r.error) throw new Error(`${a.type} failed: ${r.error.code} ${r.error.message}`);
  return r;
}

export function tryAct(s: GameState, pid: string, a: Action, now = T0): Step {
  return applyAction(s, pid, a, now, rng);
}

export const cardAt = (s: GameState, pid: string, slot: number) => s.players.find((p) => p.id === pid)!.slots[slot]!.card;
export const top = (s: GameState) => s.discard[s.discard.length - 1];
export const code = (x: Card | null | undefined) => (x ? `${['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][x.rank]}${x.suit}` : null);
