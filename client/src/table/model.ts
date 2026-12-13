/**
 * What the table shows for this player right now, derived from the server view and local UI state.
 * Pure functions so the rules of the screen can be tested without a browser.
 */
import type { PlayerView, SlotRef } from '@shared/types';

export type Mode =
  | 'peekPick'
  | 'peekWait'
  | 'give'
  | 'choose'
  | 'take'
  | 'holding'
  | 'look'
  | 'pswap'
  | 'watch'
  | 'lastCall'
  | 'result'
  | 'over';

export const same = (a: SlotRef, b: SlotRef) => a.playerId === b.playerId && a.slot === b.slot;

const PLAYING = new Set(['AWAIT_ACTION', 'FINAL_TURNS', 'HOLDING_DRAWN', 'POWER_PENDING', 'LAST_CALL']);

/** Phases in which the server accepts a jump. */
export const jumpPhase = (v: PlayerView) => PLAYING.has(v.phase);

export function modeOf(v: PlayerView, takeMode: boolean): Mode {
  const me = v.players.find((p) => p.id === v.you)!;
  const myTurn = v.activeId === v.you;
  if (v.phase === 'GAME_END') return 'over';
  if (v.phase === 'ROUND_END') return 'result';
  if (v.phase === 'INITIAL_PEEK') return me.peeked ? 'peekWait' : 'peekPick';
  if (v.pendingGives.some((g) => g.giver === v.you)) return 'give';
  if (v.phase === 'LAST_CALL') return 'lastCall';
  if (myTurn && (v.phase === 'AWAIT_ACTION' || v.phase === 'FINAL_TURNS')) return takeMode && v.discardTop ? 'take' : 'choose';
  if (myTurn && v.phase === 'HOLDING_DRAWN') return 'holding';
  if (myTurn && v.phase === 'POWER_PENDING' && v.power) return v.power.stage === 'look' ? 'look' : 'pswap';
  return 'watch';
}

/** Whether Jump can be pressed: a card on the pile, the round running, and a card of your own. */
export function canJump(v: PlayerView): boolean {
  const me = v.players.find((p) => p.id === v.you)!;
  return jumpPhase(v) && !!v.discardTop && me.cardCount > 0;
}

/** Stop is offered only at the start of your own turn, with a card on the pile, before anyone called it. */
export const canStop = (v: PlayerView) => v.phase === 'AWAIT_ACTION' && v.activeId === v.you && !!v.discardTop;

/** Seat order starting after you. */
export function othersInOrder(v: PlayerView) {
  const i = v.players.findIndex((p) => p.id === v.you);
  return [...v.players.slice(i + 1), ...v.players.slice(0, i)];
}

/** Who plays after the active player, or null when nobody "plays next" (final turns, last call, between rounds). */
export function nextPlayer(v: PlayerView): string | null {
  if (v.stopCaller || !(v.phase === 'AWAIT_ACTION' || v.phase === 'HOLDING_DRAWN' || v.phase === 'POWER_PENDING')) return null;
  const i = v.players.findIndex((p) => p.id === v.activeId);
  if (i < 0) return null;
  return v.players[(i + 1) % v.players.length]!.id;
}

/**
 * Players who already had their final turn after Stop. Final turns go in seat order from the caller,
 * so they are the seats strictly between the caller and the active player.
 */
export function doneAfterStop(v: PlayerView): Set<string> {
  const out = new Set<string>();
  if (!v.stopCaller) return out;
  const n = v.players.length;
  const s = v.players.findIndex((p) => p.id === v.stopCaller);
  if (s < 0) return out;
  if (v.phase === 'LAST_CALL') {
    v.players.forEach((p) => p.id !== v.stopCaller && out.add(p.id));
    return out;
  }
  const a = v.players.findIndex((p) => p.id === v.activeId);
  for (let k = 1; k < n; k++) {
    const i = (s + k) % n;
    if (i === a) break;
    out.add(v.players[i]!.id);
  }
  return out;
}

/** Final turns left, counting the active one. */
export function finalTurnsLeft(v: PlayerView): number {
  if (v.phase !== 'FINAL_TURNS' || !v.stopCaller) return 0;
  return v.players.length - 1 - doneAfterStop(v).size;
}

export type TagKind = 'next' | 'swapped' | 'ready' | 'picking' | 'offline' | 'done' | 'stop' | 'lost' | 'noCards' | 'getsCard' | 'pickingCard';

/** One tag per seat, the most useful first. */
export function seatTag(
  v: PlayerView,
  pid: string,
  ctx: { connected: boolean; swapped: boolean; next: string | null; done: Set<string> },
): { kind: TagKind; n?: number } | null {
  const p = v.players.find((x) => x.id === pid)!;
  if (p.lostAtRound !== null && !v.settings.continueAfterLoss) return { kind: 'lost', n: p.lostAtRound };
  if (!ctx.connected) return { kind: 'offline' };
  if (v.pendingGives.some((g) => g.receiver === pid)) return { kind: 'getsCard' };
  if (v.pendingGives.some((g) => g.giver === pid)) return { kind: 'pickingCard' };
  if (p.stopCalled) return { kind: 'stop' };
  if (v.phase === 'INITIAL_PEEK') return { kind: p.peeked ? 'ready' : 'picking' };
  if (jumpPhase(v) && p.cardCount === 0) return { kind: 'noCards' };
  if (ctx.swapped) return { kind: 'swapped' };
  if (v.phase === 'FINAL_TURNS' && ctx.done.has(pid)) return { kind: 'done' };
  if (ctx.next === pid) return { kind: 'next' };
  if (p.lostAtRound !== null) return { kind: 'lost', n: p.lostAtRound };
  return null;
}

/** Remaining fraction and whole seconds of a countdown. */
export function countdown(untilMs: number, totalMs: number, nowMs: number) {
  const left = Math.max(0, untilMs - nowMs);
  return { frac: totalMs > 0 ? Math.min(1, left / totalMs) : 0, secs: Math.ceil(left / 1000) };
}

/**
 * Updates a pick list: tapping a picked card drops it, a new pick past `max` drops the oldest.
 */
export function togglePick(cur: SlotRef[], ref: SlotRef, max: number): SlotRef[] {
  if (cur.some((r) => same(r, ref))) return cur.filter((r) => !same(r, ref));
  const next = [...cur, ref];
  return next.length > max ? next.slice(next.length - max) : next;
}
