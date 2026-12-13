import { describe, expect, it } from 'vitest';
import { tableLayout, rectsOverlap, seatCards, tagRect, type Rect } from '../client/src/table/layout';

const VIEWPORTS: [number, number][] = [
  [390, 844],
  [390, 664],
  [360, 640],
  [412, 915],
  [375, 667],
  [320, 568],
  [1280, 800],
];

const inside = (r: Rect, W: number, H: number) => r.x >= 0 && r.y >= 0 && r.x + r.w <= W + 0.5 && r.y + r.h <= H + 0.5;

describe('table layout', () => {
  for (const [vw, vh] of VIEWPORTS) {
    for (let n = 2; n <= 8; n++) {
      for (const hand of [4, 5, 6, 8]) {
        for (const oppSlots of [4, 6]) {
          for (const armed of [false, true]) {
            const name = `${vw}x${vh} ${n} players, hand ${hand}, opponents ${oppSlots}${armed ? ', armed' : ''}`;
            it(name, () => {
              const L = tableLayout({ vw, vh, opponents: Array(n - 1).fill(oppSlots), hand, armed });
              // Stage fits the viewport.
              expect(L.W * L.scale).toBeLessThanOrEqual(vw + 0.5);
              expect(L.H * L.scale).toBeLessThanOrEqual(vh + 0.5);
              // Every seat is inside the stage, clear of the piles, the hand and each other.
              const piles = armed ? [L.discardArmed] : [L.deck, L.discard];
              L.seats.forEach((s, i) => {
                for (const r of s.slots) expect(inside(r, L.W, L.H), `seat ${i} slot inside`).toBe(true);
                for (const pr of piles) for (const r of s.slots) expect(rectsOverlap(r, pr), `seat ${i} vs pile`).toBe(false);
                for (const r of s.slots) for (const h of L.hand.slots) expect(rectsOverlap(r, h), `seat ${i} vs hand`).toBe(false);
                L.seats.forEach((o, j) => {
                  if (j <= i) return;
                  for (const a of s.slots) for (const b of o.slots) expect(rectsOverlap(a, b), `seat ${i} vs seat ${j}`).toBe(false);
                });
                expect(s.card.w, `seat ${i} card width`).toBeGreaterThanOrEqual(16);
                // Clear of the header buttons, and the tag (up to 80 wide, centred) clear of the hand.
                for (const r of s.slots) expect(rectsOverlap(r, L.headerButtons), `seat ${i} vs header`).toBe(false);
                if (!armed) {
                  const tag = tagRect(s, L.topTagW);
                  expect(rectsOverlap(tag, L.hand.box), `seat ${i} tag vs hand`).toBe(false);
                  L.seats.forEach((o, j) => {
                    if (j !== i) expect(rectsOverlap(tag, seatCards(o)), `seat ${i} tag vs seat ${j}`).toBe(false);
                  });
                  // The caption, peek panel and drawn card stay clear of seats and their tags.
                  for (const r of [seatCards(s), tag]) {
                    expect(rectsOverlap(r, L.caption), `seat ${i} vs caption`).toBe(false);
                    expect(rectsOverlap(r, L.peekPanel), `seat ${i} vs peek panel`).toBe(false);
                    expect(rectsOverlap(r, L.drawn.card), `seat ${i} vs drawn card`).toBe(false);
                  }
                }
              });
              expect(L.peekPanel.y + L.peekPanel.h, 'peek panel above the hand').toBeLessThanOrEqual(L.hand.box.y);
              expect(L.peekScale, 'peeked cards stay readable').toBeGreaterThanOrEqual(0.6);
              if (!armed) expect(L.caption.w, 'caption has room').toBeGreaterThanOrEqual(120);
              // Hand fits, above the prompt and right of the "You" block.
              for (const h of L.hand.slots) {
                expect(inside(h, L.W, L.H)).toBe(true);
                expect(h.x + h.w).toBeLessThanOrEqual(L.W - 16);
                expect(h.y + h.h).toBeLessThan(L.promptY);
              }
              // Action bar: Jump's right edge stays inside.
              expect(L.bar.x + L.bar.w).toBeLessThanOrEqual(L.W - 16);
              expect(L.bar.y + L.bar.h).toBeLessThanOrEqual(L.H);
            });
          }
        }
      }
    }
  }

  it('matches the spec numbers for 6 players at 390x844', () => {
    const L = tableLayout({ vw: 390, vh: 844, opponents: [4, 4, 4, 4, 4], hand: 4, armed: false });
    expect(L.seats.map((s) => [s.x, s.y])).toEqual([
      [12, 372],
      [12, 188],
      [159, 58],
      [305, 188],
      [305, 372],
    ]);
    expect(L.seats[0]!.card).toEqual({ w: 34, h: 47 });
    expect(L.hand.slots[0]).toEqual({ x: 121, y: 530, w: 68, h: 94 });
  });

  it('matches the spec numbers for 8 players at 390x844, armed', () => {
    const L = tableLayout({ vw: 390, vh: 844, opponents: Array(7).fill(4), hand: 4, armed: true });
    expect(L.seats.map((s) => [s.x, s.y])).toEqual([
      [6, 374],
      [6, 216],
      [28, 54],
      [150, 54],
      [272, 54],
      [295, 216],
      [295, 374],
    ]);
  });
});
