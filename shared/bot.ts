/**
 * A bot that chooses actions from a PlayerView only (the same information a human client has).
 * Used by the headless smoke client and by the simulation tests.
 */
import type { Action, PlayerView, SlotRef } from './types';

export interface BotOptions {
  /** Chance to call Stop at the start of a turn (0..1). */
  stopChance?: number;
}

/**
 * Picks one legal looking action for `view.you`, or null when the bot should wait.
 * @param view The bot's current view.
 * @param rng Function returning floats in [0, 1).
 * @param nowMs Current time in the server clock (epoch ms), used for the draw gate.
 * @param opts Behaviour tuning.
 * @returns An action to send, or null.
 */
export function botAction(view: PlayerView, rng: () => number, nowMs: number, opts: BotOptions = {}): Action | null {
  const me = view.players.find((p) => p.id === view.you)!;
  const pick = <T>(xs: T[]): T => xs[Math.floor(rng() * xs.length)]!;
  const myDown = me.slots.map((s, i) => (s.state === 'down' ? i : -1)).filter((i) => i >= 0);
  const allDown: SlotRef[] = [];
  for (const p of view.players) p.slots.forEach((s, i) => s.state === 'down' && allDown.push({ playerId: p.id, slot: i }));

  if (view.phase === 'INITIAL_PEEK') {
    if (me.peeked || myDown.length < 2) return null;
    const a = pick(myDown);
    const b = pick(myDown.filter((x) => x !== a));
    return { type: 'peekInitial', slots: [a, b] };
  }
  if (view.phase === 'ROUND_END') return me.acked ? null : { type: 'ackRound' };

  const give = view.pendingGives.find((g) => g.giver === view.you);
  if (give && myDown.length) return { type: 'giveCard', slot: pick(myDown) };

  if (view.activeId !== view.you) return null;
  switch (view.phase) {
    case 'AWAIT_ACTION':
    case 'FINAL_TURNS': {
      if (view.phase === 'AWAIT_ACTION' && rng() < (opts.stopChance ?? 0.05)) return { type: 'callStop' };
      if (nowMs < view.jump.drawGateUntilMs) return null;
      if (view.discardTop && myDown.length && rng() < 0.3) return { type: 'takeDiscard', slot: pick(myDown) };
      return { type: 'drawDeck' };
    }
    case 'HOLDING_DRAWN':
      if (myDown.length && rng() < 0.55) return { type: 'swapDrawn', slot: pick(myDown) };
      return { type: 'discardDrawn' };
    case 'POWER_PENDING': {
      const pw = view.power!;
      if (pw.stage === 'look') {
        const need = pw.kind === 'K' ? 2 : 1;
        if (allDown.length < need || rng() < 0.15) return { type: 'powerSwap', skip: true };
        const targets: SlotRef[] = [];
        while (targets.length < need) {
          const t = pick(allDown);
          if (!targets.some((x) => x.playerId === t.playerId && x.slot === t.slot)) targets.push(t);
        }
        return { type: 'powerLook', targets };
      }
      const cand = pw.looked.filter((r) => r.playerId !== view.you);
      if (!cand.length || !myDown.length || rng() < 0.4) return { type: 'powerSwap', skip: true };
      return { type: 'powerSwap', looked: pick(cand), mySlot: pick(myDown) };
    }
    default:
      return null;
  }
}
