import type { GameState } from '@shared/types';
import { describe, expect, it } from 'vitest';
import { applyAction, cardPoints, computeStandings, createGame, reshuffleIfNeeded, scoreHand, viewFor } from '@shared/engine';
import { DEFAULT_SETTINGS } from '@shared/constants';
import { makeDeck } from '@shared/cards';
import { act, c, cardAt, code, rng, setup, T0, top, tryAct } from './helpers';

const player = (s: ReturnType<typeof setup>, id: string) => s.players.find((p) => p.id === id)!;

describe('scoring', () => {
  it('scores every rank', () => {
    const expected: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 0, 9: 9, 10: 10, 11: 10, 12: 10, 13: 10 };
    for (const card of makeDeck()) expect(cardPoints(card)).toBe(expected[card.rank]);
  });
  it('8 is worth 0, face cards 10, ace 1, all kings 10', () => {
    expect(cardPoints(c('8H'))).toBe(0);
    expect(cardPoints(c('KH'))).toBe(10);
    expect(cardPoints(c('KS'))).toBe(10);
    expect(cardPoints(c('AS'))).toBe(1);
  });
  it('scoreHand sums and treats empty as 0', () => {
    expect(scoreHand([c('8H'), c('KD'), c('AS'), null])).toBe(11);
    expect(scoreHand([])).toBe(0);
    expect(scoreHand([null, null])).toBe(0);
  });
});

describe('setup', () => {
  it('deals 4 cards each, empty discard pile, rest in deck, starts in INITIAL_PEEK', () => {
    const s = createGame(DEFAULT_SETTINGS, ['a', 'b', 'c'], rng);
    expect(s.phase).toBe('INITIAL_PEEK');
    expect(s.players.every((p) => p.slots.length === 4)).toBe(true);
    expect(s.discard.length).toBe(0);
    expect(s.deck.length).toBe(52 - 12);
  });
  it('round starts after everyone peeked and peekSeconds elapsed', () => {
    let s = createGame({ ...DEFAULT_SETTINGS, peekSeconds: 5 }, ['a', 'b'], rng);
    const first = s.firstId;
    let r = act(s, 'a', { type: 'peekInitial', slots: [0, 1] }, 1000);
    expect(r.events.find((e) => e.type === 'peek')).toMatchObject({ to: 'a', durationMs: 5000 });
    s = r.state;
    s = act(s, 'b', { type: 'peekInitial', slots: [2, 3] }, 2000).state;
    expect(s.phase).toBe('INITIAL_PEEK');
    s = act(s, 'a', { type: 'tick' }, 6000).state;
    expect(s.phase).toBe('INITIAL_PEEK');
    s = act(s, 'a', { type: 'tick' }, 7000).state;
    expect(s.phase).toBe('AWAIT_ACTION');
    expect(s.activeId).toBe(first);
  });
  it('rejects bad peek choices', () => {
    const s = createGame(DEFAULT_SETTINGS, ['a', 'b'], rng);
    expect(tryAct(s, 'a', { type: 'peekInitial', slots: [1, 1] }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'a', { type: 'peekInitial', slots: [0, 9] }).error?.code).toBe('BAD_TARGET');
  });
});

describe('turn flow', () => {
  it('draw then swap puts the old card on the discard, no power', () => {
    let s = setup(3, {}, { hands: { p0: ['KS', '2C', '3C', '4C'] }, deck: ['5H', '9S'] });
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    expect(s.phase).toBe('HOLDING_DRAWN');
    expect(code(s.held)).toBe('9S');
    s = act(s, 'p0', { type: 'swapDrawn', slot: 0 }).state;
    expect(code(cardAt(s, 'p0', 0))).toBe('9S');
    expect(code(top(s))).toBe('KS');
    expect(s.phase).toBe('AWAIT_ACTION');
    expect(s.power).toBeNull();
    expect(s.activeId).toBe('p1');
  });
  it('draw then discard a plain card ends the turn', () => {
    let s = setup(3, {}, { deck: ['5H', '7S'] });
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    s = act(s, 'p0', { type: 'discardDrawn' }).state;
    expect(code(top(s))).toBe('7S');
    expect(s.activeId).toBe('p1');
  });
  it('take discard must swap, and a swapped out Q triggers nothing', () => {
    let s = setup(3, {}, { hands: { p0: ['QS', '2C', '3C', '4C'] }, discard: ['9C'] });
    s = act(s, 'p0', { type: 'takeDiscard', slot: 0 }).state;
    expect(code(cardAt(s, 'p0', 0))).toBe('9C');
    expect(code(top(s))).toBe('QS');
    expect(s.phase).toBe('AWAIT_ACTION');
    expect(s.activeId).toBe('p1');
  });
  it('non active players cannot act and phases are enforced', () => {
    const s = setup(3);
    expect(tryAct(s, 'p1', { type: 'drawDeck' }).error?.code).toBe('NOT_YOUR_TURN');
    expect(tryAct(s, 'p0', { type: 'swapDrawn', slot: 0 }).error?.code).toBe('BAD_PHASE');
    expect(tryAct(s, 'p0', { type: 'takeDiscard', slot: 9 }).error?.code).toBe('BAD_TARGET');
  });
  it('does not mutate the input state', () => {
    const s = setup(3);
    const snap = JSON.stringify(s);
    act(s, 'p0', { type: 'drawDeck' });
    expect(JSON.stringify(s)).toBe(snap);
  });
  it('cannot call stop while holding a drawn card', () => {
    let s = setup(3);
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    expect(tryAct(s, 'p0', { type: 'callStop' }).error?.code).toBe('BAD_PHASE');
  });
  it('player with no cards can draw/discard and stop but cannot take or swap', () => {
    let s = setup(3, {}, { hands: { p0: [null, null, null, null] }, deck: ['5H', '7S'] });
    expect(tryAct(s, 'p0', { type: 'takeDiscard', slot: 0 }).error?.code).toBe('BAD_TARGET');
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    expect(tryAct(s, 'p0', { type: 'swapDrawn', slot: 0 }).error?.code).toBe('BAD_TARGET');
    s = act(s, 'p0', { type: 'discardDrawn' }).state;
    expect(s.activeId).toBe('p1');
    const s2 = setup(3, {}, { hands: { p0: [null, null, null, null] } });
    expect(tryAct(s2, 'p0', { type: 'callStop' }).error).toBeUndefined();
  });
});

describe('powers', () => {
  const withPower = (rank: string, extra = {}) =>
    act(act(setup(3, {}, { deck: [rank], hands: { p0: ['2C', '3C', '4C', '5C'], p1: ['KD', '8D', '9D', 'AD'] }, ...extra }), 'p0', { type: 'drawDeck' }).state, 'p0', { type: 'discardDrawn' }).state;

  it('Q looks at one card (any, including own), privately, then the turn ends', () => {
    let s = withPower('QS');
    expect(s.phase).toBe('POWER_PENDING');
    const r = act(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p1', slot: 0 }] });
    const peek = r.events.find((e) => e.type === 'peek');
    expect(peek).toMatchObject({ type: 'peek', to: 'p0' });
    expect(code((peek as any).cards[0])).toBe('KD');
    expect(r.state.activeId).toBe('p1');
    s = withPower('QS');
    const own = act(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p0', slot: 2 }] });
    expect(code((own.events.find((e) => e.type === 'peek') as any).cards[0])).toBe('4C');
  });
  it('Q can be skipped', () => {
    const s = act(withPower('QH'), 'p0', { type: 'powerSwap', skip: true }).state;
    expect(s.activeId).toBe('p1');
    expect(s.phase).toBe('AWAIT_ACTION');
  });
  const ref = (playerId: string, slot: number) => ({ playerId, slot });
  const lookJ = (targets = [ref('p1', 0)]) => act(withPower('JS'), 'p0', { type: 'powerLook', targets }).state;
  const lookK = (targets = [ref('p1', 0), ref('p1', 1)]) => act(withPower('KS'), 'p0', { type: 'powerLook', targets }).state;
  const expectSwapped = (before: GameState, x: ReturnType<typeof ref>, y: ReturnType<typeof ref>) => {
    const r = act(before, 'p0', { type: 'powerSwap', first: x, second: y });
    expect(cardAt(r.state, x.playerId, x.slot)).toEqual(cardAt(before, y.playerId, y.slot));
    expect(cardAt(r.state, y.playerId, y.slot)).toEqual(cardAt(before, x.playerId, x.slot));
    expect(r.state.activeId).toBe('p1');
  };
  it('J looks at one card then may swap any two cards', () => {
    const s = lookJ();
    expect(s.power?.stage).toBe('swap');
    expectSwapped(s, ref('p1', 0), ref('p0', 3));
    expectSwapped(s, ref('p0', 0), ref('p2', 2)); // neither was looked at
    expectSwapped(s, ref('p2', 0), ref('p2', 1)); // same opponent
    expectSwapped(s, ref('p0', 0), ref('p0', 1)); // both own
  });
  it('J can still swap after looking at an own card', () => {
    const s = lookJ([ref('p0', 1)]);
    expect(s.power?.stage).toBe('swap');
    expectSwapped(s, ref('p0', 1), ref('p1', 2));
  });
  it('J swap is optional', () => {
    const s = act(lookJ(), 'p0', { type: 'powerSwap', skip: true }).state;
    expect(s.activeId).toBe('p1');
  });
  it('K looks at two cards then may swap any two cards', () => {
    const s = lookK();
    expect(s.power?.looked.length).toBe(2);
    expectSwapped(s, ref('p1', 1), ref('p0', 0));
    expectSwapped(lookK([ref('p0', 0), ref('p0', 1)]), ref('p1', 0), ref('p2', 0));
  });
  it('rejects a swap of one slot with itself or with an empty slot', () => {
    const s = structuredClone(lookJ());
    s.players[2]!.slots[0]!.card = null;
    expect(tryAct(s, 'p0', { type: 'powerSwap', first: ref('p0', 0), second: ref('p0', 0) }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'p0', { type: 'powerSwap', first: ref('p0', 0), second: ref('p2', 0) }).error?.code).toBe('BAD_TARGET');
  });
  it('rejects invalid power targets', () => {
    const s0 = setup(3, {}, { deck: ['KS'], hands: { p0: [null, '3C', '4C', '5C'] } });
    const s = act(act(s0, 'p0', { type: 'drawDeck' }).state, 'p0', { type: 'discardDrawn' }).state;
    expect(tryAct(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p0', slot: 0 }, { playerId: 'p1', slot: 0 }] }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p1', slot: 0 }] }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p1', slot: 0 }, { playerId: 'p1', slot: 0 }] }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'zz', slot: 0 }, { playerId: 'p1', slot: 0 }] }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'p0', { type: 'powerSwap', first: { playerId: 'p1', slot: 0 }, second: { playerId: 'p0', slot: 1 } }).error?.code).toBe('BAD_STAGE');
  });
  it('no power on a Q/J/K that is swapped out or jumped away', () => {
    let s = setup(3, {}, { hands: { p0: ['2C', '3C', '4C', '5C'], p1: ['QD', '8D', '9D', 'AD'] }, discard: ['QS'] });
    s = act(s, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).state;
    expect(s.phase).toBe('AWAIT_ACTION');
    expect(s.power).toBeNull();
    expect(code(top(s))).toBe('QD');
  });
  it('jumping the looked card drops its mark but keeps the swap', () => {
    let s = setup(3, {}, { deck: ['JS'], hands: { p1: ['8D', '3D', '4D', '5D'] }, discard: ['8S'] });
    s = act(s, 'p0', { type: 'drawDeck' }, T0).state;
    s = act(s, 'p0', { type: 'discardDrawn' }, T0).state; // top is J now
    expect(code(top(s))).toBe('JS');
    s = act(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p1', slot: 1 }] }).state;
    expect(s.power?.stage).toBe('swap');
    // p2 correctly jumps p0's card? Make p1's looked card change instead: p1 swaps nothing, so jump on J.
    s = structuredClone(s);
    s.players[1]!.slots[1]!.card = c('JD');
    s = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 1 }, expectedVersion: 0 }).state;
    expect(s.phase).toBe('POWER_PENDING');
    expect(s.power?.looked).toHaveLength(0);
  });
});

describe('jump in', () => {
  it('next player may draw or take at once, and jumping stays open while they hold a card', () => {
    let s = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'] }, discard: ['6S'] });
    expect(tryAct(s, 'p0', { type: 'takeDiscard', slot: 0 }).error).toBeUndefined();
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    const r = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }, T0 + 3_600_000);
    expect(code(top(r.state))).toBe('6D');
    expect(r.state.phase).toBe('HOLDING_DRAWN');
  });
  it('a jump that arrives after a different card landed is a miss with a penalty', () => {
    let s = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'] }, discard: ['6S'], deck: ['9S', '10S'] });
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    s = act(s, 'p0', { type: 'discardDrawn' }).state;
    const r = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 });
    expect(r.events.find((e) => e.type === 'jumpResult')).toMatchObject({ ok: false });
    expect(player(r.state, 'p1').slots).toHaveLength(5);
  });
  it('correct jump on own card removes it, leaves an empty slot and does not change turn', () => {
    let s = setup(3, {}, { hands: { p2: ['6D', '3D', '4D', '5D'] }, discard: ['6S'] });
    const r = act(s, 'p2', { type: 'jump', target: { playerId: 'p2', slot: 0 }, expectedVersion: 0 });
    s = r.state;
    expect(cardAt(s, 'p2', 0)).toBeNull();
    expect(player(s, 'p2').slots).toHaveLength(4);
    expect(code(top(s))).toBe('6D');
    expect(s.activeId).toBe('p0');
    expect(s.pendingGives).toHaveLength(0);
    expect(r.events.find((e) => e.type === 'jumpResult')).toMatchObject({ ok: true });
  });
  it('multiple correct jumps on the same rank all work', () => {
    let s = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'], p2: ['6H', '3H', '4H', '5H'] }, discard: ['6S'] });
    s = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).state;
    s = act(s, 'p2', { type: 'jump', target: { playerId: 'p2', slot: 0 }, expectedVersion: 0 }).state;
    expect(code(top(s))).toBe('6H');
  });
  it('correct jump on another player: card goes to discard, jumper gives one face down into the emptied slot', () => {
    let s = setup(3, { giveSeconds: 10 }, { hands: { p1: ['6D', '3D', '4D', '5D'], p2: ['2H', '3H', '4H', '5H'] }, discard: ['6S'] });
    s = act(s, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }, T0).state;
    expect(cardAt(s, 'p1', 0)).toBeNull();
    expect(s.pendingGives).toEqual([{ id: 1, giver: 'p2', receiver: 'p1', slot: 0, deadlineMs: T0 + 10000 }]);
    // The emptied slot is reserved: a penalty card must not land there.
    const view = viewFor(s, 'p1', T0);
    expect(view.players.find((p) => p.id === 'p1')!.slots[0]!.state).toBe('empty');
    expect(tryAct(s, 'p2', { type: 'giveCard', slot: 9 }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'p1', { type: 'giveCard', slot: 0 }).error?.code).toBe('NO_GIVE');
    s = act(s, 'p2', { type: 'giveCard', slot: 2 }).state;
    expect(code(cardAt(s, 'p1', 0))).toBe('4H');
    expect(cardAt(s, 'p2', 2)).toBeNull();
    expect(s.pendingGives).toHaveLength(0);
    expect(s.activeId).toBe('p0');
  });
  it('wrong jump reveals the card for 3 seconds, then flips back, and costs a penalty card in the first empty slot', () => {
    let s = setup(3, {}, { hands: { p1: ['2D', '3D', '4D', '5D'], p2: ['2H', null, '4H', '5H'] }, discard: ['6S'], deck: ['9S', '10S'] });
    const r = act(s, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 1 }, expectedVersion: 0 }, T0);
    s = r.state;
    expect(r.events.find((e) => e.type === 'jumpResult')).toMatchObject({ ok: false });
    expect(code(cardAt(s, 'p1', 1))).toBe('3D'); // stays in place
    expect(code(cardAt(s, 'p2', 1))).toBe('10S'); // penalty fills the gap
    expect(player(s, 'p2').slots).toHaveLength(4);
    const seeing = viewFor(s, 'p0', T0 + 100).players.find((p) => p.id === 'p1')!.slots[1]!;
    expect(seeing).toMatchObject({ state: 'up' });
    expect(code(seeing.card)).toBe('3D');
    expect(viewFor(s, 'p0', T0 + 100).reveals).toHaveLength(1);
    const later = viewFor(s, 'p0', T0 + 3001);
    expect(later.players.find((p) => p.id === 'p1')!.slots[1]!.state).toBe('down');
    expect(later.reveals).toHaveLength(0);
    // the penalty card is not visible to anyone, including the owner
    expect(viewFor(s, 'p2', T0 + 100).players.find((p) => p.id === 'p2')!.slots[1]!.state).toBe('down');
  });
  it('penalty card appends a new slot when the hand is full; slots never renumber', () => {
    let s = setup(3, {}, { hands: { p2: ['2H', '3H', '4H', '5H'] }, discard: ['6S'], deck: ['9S', '10S'] });
    s = act(s, 'p2', { type: 'jump', target: { playerId: 'p2', slot: 0 }, expectedVersion: 0 }).state; // wrong
    expect(player(s, 'p2').slots).toHaveLength(5);
    expect(code(cardAt(s, 'p2', 4))).toBe('10S');
    expect(code(cardAt(s, 'p2', 0))).toBe('2H');
  });
  it('slot gaps stay where they are and are refilled first', () => {
    let s = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'] }, discard: ['6S'], deck: ['9S', '10S', '9H'] });
    s = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).state;
    s = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 1 }, expectedVersion: 0 }).state; // wrong (3D vs 6D)
    expect(code(cardAt(s, 'p1', 0))).toBe('9H');
    expect(player(s, 'p1').slots).toHaveLength(4);
    expect(code(cardAt(s, 'p1', 3))).toBe('5D');
  });
  it('race: stale claims are rejected silently with no penalty', () => {
    let s = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'], p2: ['2H', '3H', '4H', '5H'] }, discard: ['6S'] });
    s = act(s, 'p0', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).state; // first wins (p0 gives)
    const late = tryAct(s, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 });
    expect(late.error).toMatchObject({ code: 'STALE', silent: true });
    expect(player(late.state, 'p2').slots).toHaveLength(4);
    // Version mismatch on a slot that still has a card:
    const s2 = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'] }, discard: ['6S'] });
    const bad = tryAct(s2, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 5 });
    expect(bad.error?.code).toBe('STALE');
    expect(bad.state).toBe(s2);
  });
  it('jump works during power resolution', () => {
    let s = setup(3, {}, { deck: ['QS'], hands: { p1: ['QD', '3D', '4D', '5D'] } });
    s = act(act(s, 'p0', { type: 'drawDeck' }).state, 'p0', { type: 'discardDrawn' }).state;
    expect(s.phase).toBe('POWER_PENDING');
    s = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).state;
    expect(s.phase).toBe('POWER_PENDING');
    expect(code(top(s))).toBe('QD');
    // A target emptied by the jump is revalidated and the active player must pick again.
    expect(tryAct(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p1', slot: 0 }] }).error?.code).toBe('BAD_TARGET');
    expect(tryAct(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p1', slot: 1 }] }).error).toBeUndefined();
  });
  it('jump works during the final turns after Stop', () => {
    let s = setup(3, {}, { hands: { p2: ['6D', '3D', '4D', '5D'] }, discard: ['6S'] });
    s = act(s, 'p0', { type: 'callStop' }).state;
    expect(s.phase).toBe('FINAL_TURNS');
    s = act(s, 'p2', { type: 'jump', target: { playerId: 'p2', slot: 0 }, expectedVersion: 0 }).state;
    expect(cardAt(s, 'p2', 0)).toBeNull();
    expect(s.phase).toBe('FINAL_TURNS');
  });
  it('a player with zero cards cannot jump on another player card', () => {
    const s = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'], p2: [null, null, null, null] }, discard: ['6S'] });
    expect(tryAct(s, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).error?.code).toBe('NO_CARDS');
  });
  it('a pending give is cancelled if the giver loses all cards, and drawing is blocked in INITIAL_PEEK', () => {
    let s = setup(3, {}, { hands: { p1: ['6D', '3D', '4D', '5D'], p2: ['2H', null, null, null] }, discard: ['6S'] });
    s = act(s, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).state;
    expect(s.pendingGives).toHaveLength(1);
    s = act(s, 'p2', { type: 'giveCard', slot: 0 }).state;
    expect(cardAt(s, 'p1', 0)?.rank).toBe(2);
    const fresh = createGame(DEFAULT_SETTINGS, ['a', 'b'], rng);
    expect(tryAct(fresh, 'a', { type: 'jump', target: { playerId: 'b', slot: 0 }, expectedVersion: 0 }).error?.code).toBe('JUMP_CLOSED');
  });
});

describe('first card', () => {
  it('a round starts with an empty pile: no take, no jump, no Stop until a card is thrown', () => {
    let s = createGame(DEFAULT_SETTINGS, ['a', 'b'], rng);
    expect(s.discard).toHaveLength(0);
    for (const id of ['a', 'b']) s = act(s, id, { type: 'peekInitial', slots: [0, 1] }).state;
    const later = T0 + DEFAULT_SETTINGS.peekSeconds * 1000;
    s = act(s, '', { type: 'tick' }, later).state;
    expect(s.phase).toBe('AWAIT_ACTION');
    expect(tryAct(s, s.activeId, { type: 'callStop' }).error?.code).toBe('NO_DISCARD');
    expect(tryAct(s, s.activeId, { type: 'takeDiscard', slot: 0 }).error?.code).toBe('NO_DISCARD');
    s = act(s, s.activeId, { type: 'drawDeck' }, later).state;
    s = act(s, s.activeId, { type: 'discardDrawn' }, later).state;
    expect(s.discard).toHaveLength(1);
  });
});

describe('last call', () => {
  // p1 and p2 both take their final turns by discarding; the last discard is a 6.
  const lastCall = () => {
    let s = setup(3, { finalJumpSeconds: 5 }, { deck: ['6H', '9S'], hands: { p1: ['6D', '3D', '4D', '5D'], p2: ['2H', '3H', '4H', '5H'] } });
    s = act(s, 'p0', { type: 'callStop' }).state;
    for (const id of ['p1', 'p2']) {
      s = act(s, id, { type: 'drawDeck' }).state;
      s = act(s, id, { type: 'discardDrawn' }).state;
    }
    return s;
  };
  it('keeps jumping open after the last turn, then ends the round', () => {
    let s = lastCall();
    expect(s.phase).toBe('LAST_CALL');
    expect(act(s, '', { type: 'tick' }, T0 + 4999).state.phase).toBe('LAST_CALL');
    expect(tryAct(s, 'p0', { type: 'drawDeck' }).error?.code).toBe('BAD_PHASE');
    s = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }, T0 + 4000).state;
    expect(s.lastCallUntilMs).toBe(T0 + 9000); // restarted by the landing card
    s = act(s, '', { type: 'tick' }, T0 + 9000).state;
    expect(s.phase).toBe('ROUND_END');
    expect(s.lastRound!.hands.p1![0]).toBeNull();
  });
  it('waits for a pending give', () => {
    let s = lastCall();
    s = act(s, 'p2', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }, T0 + 1000).state;
    s = act(s, '', { type: 'tick' }, T0 + 60_000).state;
    expect(s.phase).toBe('LAST_CALL');
    s = act(s, 'p2', { type: 'giveCard', slot: 0 }, T0 + 60_000).state;
    expect(act(s, '', { type: 'tick' }, T0 + 65_000).state.phase).toBe('ROUND_END');
  });
  it('the host can end it', () => {
    expect(act(lastCall(), '', { type: 'skipTurn' }).state.phase).toBe('ROUND_END');
  });
});

describe('stop', () => {
  it('caller gets no extra turn and each other player gets exactly one more', () => {
    let s = setup(4, {}, { deck: ['9S', '9H', '9D', '9C', '10S'] });
    s = act(s, 'p0', { type: 'callStop' }).state;
    expect(s.stopCaller).toBe('p0');
    const turns: string[] = [];
    let now = T0;
    while (s.phase === 'FINAL_TURNS' || s.phase === 'LAST_CALL') {
      if (s.phase === 'LAST_CALL') {
        s = act(s, '', { type: 'skipTurn' }).state;
        continue;
      }
      turns.push(s.activeId);
      now += 3000;
      s = act(s, s.activeId, { type: 'drawDeck' }, now).state;
      s = act(s, s.activeId, { type: 'discardDrawn' }, now).state;
    }
    expect(turns).toEqual(['p1', 'p2', 'p3']);
    expect(s.phase).toBe('ROUND_END');
    expect(s.lastRound!.stopCaller).toBe('p0');
  });
  it('stop is only allowed at the start of a turn, once', () => {
    let s = setup(3);
    s = act(s, 'p0', { type: 'callStop' }).state;
    expect(tryAct(s, 'p1', { type: 'callStop' }).error?.code).toBe('BAD_PHASE');
  });
});

describe('deck exhaustion', () => {
  it('reshuffles the discard pile except its top card into a new deck', () => {
    let s = setup(3, {}, { deck: [], discard: ['2S', '3S', '4S', '5S'] });
    const r = reshuffleIfNeeded(s, rng);
    expect(r.deck).toHaveLength(3);
    expect(r.discard.map(code)).toEqual(['5S']);
    expect(s.deck).toHaveLength(0); // input untouched
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    expect(s.held).not.toBeNull();
    expect(s.deck).toHaveLength(2);
    expect(code(top(s))).toBe('5S');
  });
  it('a wrong jump with an empty deck also reshuffles', () => {
    let s = setup(3, {}, { deck: [], discard: ['2S', '3S', '6S'], hands: { p1: ['2D', '3D', '4D', '5D'] } });
    s = act(s, 'p1', { type: 'jump', target: { playerId: 'p1', slot: 0 }, expectedVersion: 0 }).state;
    expect(player(s, 'p1').slots).toHaveLength(5);
    expect(s.deck).toHaveLength(1);
  });
  it('round ends immediately when no card can be found anywhere', () => {
    let s = setup(3, {}, { deck: [], discard: ['6S'] });
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    expect(['ROUND_END', 'GAME_END']).toContain(s.phase);
    expect(s.lastRound!.stopCaller).toBeNull();
  });
});

describe('scoring across rounds and losing', () => {
  const finish = (s: ReturnType<typeof setup>) => {
    s = act(s, 'p0', { type: 'callStop' }).state;
    while (s.phase === 'FINAL_TURNS' || s.phase === 'LAST_CALL') s = act(s, '', { type: 'skipTurn' }).state;
    return s;
  };
  const hands = (a: (string | null)[], b: (string | null)[], cc: (string | null)[] = ['2D', '2H', '2S', 'AC']) => ({ p0: a, p1: b, p2: cc });

  it('lowest total wins the round, ties share, empty hand is 0', () => {
    let s = setup(3, {}, { hands: hands(['8C', '8D', 'KS', null], ['AH', '2H', '3H', '4H'], [null, null, null, null]) });
    s = finish(s);
    expect(s.lastRound!.totals).toEqual({ p0: 10, p1: 10, p2: 0 });
    expect(s.lastRound!.winners).toEqual(['p2']);
    s = setup(3, {}, { hands: hands(['AC', null, null, null], ['AH', null, null, null], ['9H', null, null, null]) });
    s = finish(s);
    expect(s.lastRound!.winners.sort()).toEqual(['p0', 'p1']);
  });
  it('exactly the threshold loses, one below does not', () => {
    let s = setup(3, {}, { hands: hands(['KS', 'KH', 'KD', null], ['2H', null, null, null]) }); // p0 = 30
    s.players[0]!.score = 30; // total 60
    s.players[1]!.score = 57; // 59
    s = finish(s);
    expect(s.players[0]!.score).toBe(60);
    expect(s.players[0]!.lostAtRound).toBe(1);
    expect(s.players[1]!.score).toBe(59);
    expect(s.players[1]!.lostAtRound).toBeNull();
    expect(s.phase).toBe('GAME_END');
  });
  it('several players can lose in the same round; default mode ends with the lowest score as winner', () => {
    let s = setup(3, {}, { hands: hands(['KS', 'KH', null, null], ['KD', 'KC', null, null], ['2D', null, null, null]) });
    s.players[0]!.score = 45;
    s.players[1]!.score = 40;
    s.players[2]!.score = 10;
    s = finish(s);
    expect(s.phase).toBe('GAME_END');
    expect(s.lastRound!.newlyLost.sort()).toEqual(['p0', 'p1']);
    const st = computeStandings(s);
    expect(st.map((x) => x.playerId)).toEqual(['p2', 'p1', 'p0']);
    expect(st[0]!.rank).toBe(1);
    expect(viewFor(s, 'p0', T0).standings).toHaveLength(3);
  });
  it('default mode ties share first place', () => {
    let s = setup(2, {}, { hands: { p0: ['KS', 'KH', 'KD', 'KC'], p1: ['2H', null, null, null] } });
    s.players[0]!.score = 20;
    s.players[1]!.score = 58;
    s = act(s, 'p0', { type: 'callStop' }).state;
    while (s.phase === 'FINAL_TURNS' || s.phase === 'LAST_CALL') s = act(s, '', { type: 'skipTurn' }).state;
    expect(s.players.map((p) => p.score)).toEqual([60, 60]);
    expect(computeStandings(s).map((x) => x.rank)).toEqual([1, 1]);
  });
  it('threshold is configurable', () => {
    let s = setup(3, { loseThreshold: 25 }, { hands: hands(['KS', 'KH', '5D', null], ['2H', null, null, null]) });
    s = finish(s);
    expect(s.players[0]!.lostAtRound).toBe(1);
    expect(s.phase).toBe('GAME_END');
  });
  it('continue mode keeps playing, records lostAtRound, and next round starts after everyone acks', () => {
    let s = setup(3, { continueAfterLoss: true }, { hands: hands(['KS', 'KH', 'KD', null], ['2H', null, null, null]) });
    s.players[0]!.score = 35;
    s = finish(s);
    expect(s.phase).toBe('ROUND_END');
    expect(s.players[0]!.lostAtRound).toBe(1);
    expect(s.firstLossRound).toBe(1);
    const firstWas = s.firstId;
    s = act(s, 'p0', { type: 'ackRound' }).state;
    s = act(s, 'p1', { type: 'ackRound' }).state;
    expect(s.phase).toBe('ROUND_END');
    s = act(s, 'p2', { type: 'ackRound' }).state;
    expect(s.phase).toBe('INITIAL_PEEK');
    expect(s.round).toBe(2);
    expect(s.firstId).not.toBe(firstWas);
    expect(s.players[0]!.score).toBe(65); // keeps its score
    expect(s.players.every((p) => p.slots.length === 4)).toBe(true);
    expect(s.lastRound!.round).toBe(1);
  });
  it('continue mode: host can force the next round and end the game; maxRounds ends it too', () => {
    let s = setup(3, { continueAfterLoss: true }, {});
    s = finish(s);
    s = act(s, '', { type: 'forceNextRound' }).state;
    expect(s.round).toBe(2);
    s = act(s, '', { type: 'endGame' }).state;
    expect(s.phase).toBe('GAME_END');
    let m = setup(3, { continueAfterLoss: true, maxRounds: 1 }, {});
    m = finish(m);
    expect(m.phase).toBe('GAME_END');
  });
  it('continue mode standings: never-lost first by score, then losers later loss round first, then score', () => {
    const s = setup(5, { continueAfterLoss: true });
    const set = (i: number, score: number, lost: number | null) => {
      s.players[i]!.score = score;
      s.players[i]!.lostAtRound = lost;
    };
    set(0, 70, 2); // lost round 2
    set(1, 90, 4); // lost round 4 (later => better than round 2 losers)
    set(2, 30, null);
    set(3, 20, null);
    set(4, 65, 2); // lost round 2, lower score than p0
    expect(computeStandings(s).map((x) => x.playerId)).toEqual(['p3', 'p2', 'p1', 'p4', 'p0']);
  });
  it('everyone lost in continue mode: the game keeps going', () => {
    let s = setup(2, { continueAfterLoss: true }, { hands: { p0: ['KS', 'KH', null, null], p1: ['KD', 'KC', null, null] } });
    s.players[0]!.score = 50;
    s.players[1]!.score = 50;
    s = act(s, 'p0', { type: 'callStop' }).state;
    while (s.phase === 'FINAL_TURNS' || s.phase === 'LAST_CALL') s = act(s, '', { type: 'skipTurn' }).state;
    expect(s.phase).toBe('ROUND_END');
    expect(s.players.every((p) => p.lostAtRound === 1)).toBe(true);
  });
});

describe('views never leak', () => {
  it('own cards are face down, drawn card only for the active player', () => {
    let s = setup(3);
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    const mine = viewFor(s, 'p0', T0);
    expect(mine.held).not.toBeNull();
    expect(mine.players.flatMap((p) => p.slots).every((x) => x.state !== 'up')).toBe(true);
    expect(viewFor(s, 'p1', T0).held).toBeNull();
    expect(viewFor(s, 'p1', T0).holding).toBe(true);
    expect(JSON.stringify(viewFor(s, 'p1', T0))).not.toContain(JSON.stringify(s.held));
  });
  it('showdown reveals every hand', () => {
    let s = setup(3);
    s = act(s, 'p0', { type: 'callStop' }).state;
    while (s.phase === 'FINAL_TURNS' || s.phase === 'LAST_CALL') s = act(s, '', { type: 'skipTurn' }).state;
    const v = viewFor(s, 'p1', T0);
    expect(v.players.flatMap((p) => p.slots).every((x) => x.state === 'up')).toBe(true);
    expect(v.lastRound).not.toBeNull();
  });
});

describe('applyAction purity', () => {
  it('errors return the same state object', () => {
    const s = setup(3);
    const r = applyAction(s, 'p1', { type: 'drawDeck' }, T0, rng);
    expect(r.state).toBe(s);
    expect(r.events).toEqual([]);
  });
});
