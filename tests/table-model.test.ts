import { describe, expect, it } from 'vitest';
import { viewFor } from '@shared/engine';
import { act, c, setup, T0 } from './helpers';
import { canJump, canStop, doneAfterStop, finalTurnsLeft, modeOf, nextPlayer, togglePick } from '../client/src/table/model';
import { changedSlots, toastsFor } from '../client/src/table/derive';

describe('table model', () => {
  it('plays next follows seat order and disappears after Stop', () => {
    let s = setup(4);
    expect(nextPlayer(viewFor(s, 'p0', T0))).toBe('p1');
    s = act(s, 'p0', { type: 'callStop' }).state;
    const v = viewFor(s, 'p0', T0);
    expect(v.phase).toBe('FINAL_TURNS');
    expect(nextPlayer(v)).toBeNull();
  });

  it('marks players done during final turns', () => {
    let s = setup(4);
    s = act(s, 'p0', { type: 'callStop' }).state; // p1 plays
    s = act(s, 'p1', { type: 'drawDeck' }).state;
    s = act(s, 'p1', { type: 'discardDrawn' }).state; // p2 plays
    const v = viewFor(s, 'p0', T0);
    expect([...doneAfterStop(v)]).toEqual(['p1']);
    expect(finalTurnsLeft(v)).toBe(2);
  });

  it('Stop only at the start of your turn with a card on the pile', () => {
    expect(canStop(viewFor(setup(3), 'p0', T0))).toBe(true);
    expect(canStop(viewFor(setup(3), 'p1', T0))).toBe(false);
    expect(canStop(viewFor(setup(3, {}, { discard: [] }), 'p0', T0))).toBe(false);
  });

  it('Jump needs a card on the pile and a card of your own, also while someone holds a card', () => {
    let s = setup(3);
    expect(canJump(viewFor(s, 'p1', T0))).toBe(true);
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    expect(canJump(viewFor(s, 'p1', T0))).toBe(true);
    expect(canJump(viewFor(setup(3, {}, { discard: [] }), 'p1', T0))).toBe(false);
    expect(canJump(viewFor(setup(3, {}, { hands: { p1: [null, null, null, null] } }), 'p1', T0))).toBe(false);
  });

  it('modes', () => {
    const s = setup(3);
    expect(modeOf(viewFor(s, 'p0', T0), false)).toBe('choose');
    expect(modeOf(viewFor(s, 'p0', T0), true)).toBe('take');
    expect(modeOf(viewFor(s, 'p1', T0), false)).toBe('watch');
    const held = act(s, 'p0', { type: 'drawDeck' }).state;
    expect(modeOf(viewFor(held, 'p0', T0), false)).toBe('holding');
  });

  it('a third pick drops the oldest', () => {
    const r = (slot: number) => ({ playerId: 'p0', slot });
    expect(togglePick([r(0), r(1)], r(2), 2)).toEqual([r(1), r(2)]);
    expect(togglePick([r(0), r(1)], r(1), 2)).toEqual([r(0)]);
  });
});

describe('client feedback from views', () => {
  it('names the slots of a swap that involves you', () => {
    let s = setup(3, {}, { deck: ['KS'], hands: { p0: ['2C', '3C', '4C', '5C'] } });
    const before = viewFor(s, 'p1', T0);
    s = act(s, 'p0', { type: 'drawDeck' }).state;
    s = act(s, 'p0', { type: 'discardDrawn' }).state;
    s = act(s, 'p0', { type: 'powerLook', targets: [{ playerId: 'p1', slot: 1 }, { playerId: 'p2', slot: 3 }] }).state;
    s = act(s, 'p0', { type: 'powerSwap', first: { playerId: 'p1', slot: 1 }, second: { playerId: 'p2', slot: 3 } }).state;
    const after = viewFor(s, 'p1', T0);
    const changed = changedSlots(before, after);
    expect(changed.sort()).toEqual(['p1:1', 'p2:3']);
    const fresh = after.log.filter((e) => e.seq > (before.log.at(-1)?.seq ?? 0));
    const toasts = toastsFor(fresh, 'p1', changed);
    // The King looked at one of p1's cards, then swapped it.
    expect(toasts.map((x) => x.key)).toEqual(['toast.peekedOne', 'toast.swappedYours']);
    expect(toasts[1]!.params).toEqual({ a: 'p0', b: 'p2', n: 2, m: 4 });
  });

  it('a wrong jump costs you', () => {
    const s = setup(3, {}, { discard: ['6S'], hands: { p1: ['2D', '3D', '4D', '5D'] } });
    const before = viewFor(s, 'p1', T0);
    const after = viewFor(act(s, 'p1', { type: 'jump', target: { playerId: 'p2', slot: 0 }, expectedVersion: 0 }).state, 'p1', T0);
    const fresh = after.log.filter((e) => e.seq > (before.log.at(-1)?.seq ?? 0));
    expect(toastsFor(fresh, 'p1', changedSlots(before, after)).map((x) => x.kind)).toEqual(['cost']);
    expect(c('6S').rank).toBe(6);
  });
});
