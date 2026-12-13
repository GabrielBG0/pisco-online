/**
 * Table geometry. Pure functions: viewport and hand sizes in, rectangles out (stage pixels).
 * The numbers come from the design spec for 2, 6 and 8 players; the other counts are derived.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Size {
  w: number;
  h: number;
}

export type PresetId = 'tall' | 'browser' | 'small';
export type SeatSide = 'left' | 'right' | 'top';

interface SeatAnchor {
  x: number;
  y: number;
  side: SeatSide;
}

interface Preset {
  id: PresetId;
  W: number;
  H: number;
  card: Size;
  cardArmed: Size;
  seats: Record<'LL' | 'UL' | 'T' | 'UR' | 'LR', { x: number; y: number }>;
  seatsArmed: Record<'LL' | 'UL' | 'T' | 'UR' | 'LR', { x: number; y: number }>;
  ring: Rect;
  deck: Rect;
  discard: Rect;
  labelY: number;
  discardArmed: Rect;
  hand: Rect & { gx: number; gy: number };
  you: { x: number; y: number };
  promptY: number;
  bar: { y: number; h: number };
}

const PRESETS: Record<PresetId, Preset> = {
  tall: {
    id: 'tall',
    W: 390,
    H: 844,
    card: { w: 34, h: 47 },
    cardArmed: { w: 42, h: 58 },
    seats: { LL: { x: 12, y: 372 }, UL: { x: 12, y: 188 }, T: { x: 159, y: 58 }, UR: { x: 305, y: 188 }, LR: { x: 305, y: 372 } },
    seatsArmed: { LL: { x: 6, y: 372 }, UL: { x: 6, y: 188 }, T: { x: 150, y: 56 }, UR: { x: 295, y: 188 }, LR: { x: 295, y: 372 } },
    ring: { x: 46, y: 112, w: 298, h: 404 },
    deck: { x: 104, y: 252, w: 70, h: 96 },
    discard: { x: 196, y: 244, w: 78, h: 110 },
    labelY: 360,
    discardArmed: { x: 153, y: 236, w: 84, h: 118 },
    hand: { x: 121, y: 530, w: 68, h: 94, gx: 12, gy: 8 },
    you: { x: 16, y: 540 },
    promptY: 740,
    bar: { y: 774, h: 58 },
  },
  browser: {
    id: 'browser',
    W: 390,
    H: 664,
    card: { w: 30, h: 42 },
    cardArmed: { w: 38, h: 52 },
    seats: { LL: { x: 12, y: 298 }, UL: { x: 12, y: 160 }, T: { x: 163, y: 46 }, UR: { x: 309, y: 160 }, LR: { x: 309, y: 298 } },
    seatsArmed: { LL: { x: 8, y: 304 }, UL: { x: 8, y: 160 }, T: { x: 153, y: 44 }, UR: { x: 301, y: 160 }, LR: { x: 301, y: 304 } },
    ring: { x: 38, y: 86, w: 314, h: 310 },
    deck: { x: 118, y: 218, w: 60, h: 82 },
    discard: { x: 204, y: 210, w: 70, h: 98 },
    labelY: 314,
    discardArmed: { x: 159, y: 214, w: 72, h: 100 },
    hand: { x: 139, y: 402, w: 52, h: 72, gx: 8, gy: 8 },
    you: { x: 14, y: 448 },
    promptY: 565,
    bar: { y: 602, h: 52 },
  },
  small: {
    id: 'small',
    W: 360,
    H: 640,
    card: { w: 26, h: 36 },
    cardArmed: { w: 34, h: 47 },
    seats: { LL: { x: 8, y: 282 }, UL: { x: 8, y: 166 }, T: { x: 151, y: 46 }, UR: { x: 295, y: 166 }, LR: { x: 295, y: 282 } },
    seatsArmed: { LL: { x: 6, y: 292 }, UL: { x: 6, y: 160 }, T: { x: 143, y: 44 }, UR: { x: 281, y: 160 }, LR: { x: 281, y: 292 } },
    ring: { x: 34, y: 78, w: 292, h: 308 },
    deck: { x: 108, y: 180, w: 54, h: 74 },
    discard: { x: 192, y: 174, w: 62, h: 86 },
    labelY: 264,
    discardArmed: { x: 148, y: 196, w: 64, h: 90 },
    hand: { x: 131, y: 394, w: 46, h: 64, gx: 6, gy: 6 },
    you: { x: 14, y: 438 },
    promptY: 539,
    bar: { y: 580, h: 52 },
  },
};

/** The 8 player layout, only specified for the tall preset. Others are derived from it. */
const EIGHT_TALL = {
  seats: { LL: { x: 8, y: 372 }, UL: { x: 8, y: 206 }, T1: { x: 69, y: 56 }, T2: { x: 159, y: 56 }, T3: { x: 249, y: 56 }, UR: { x: 309, y: 206 }, LR: { x: 309, y: 372 } },
  armed: { LL: { x: 6, y: 374 }, UL: { x: 6, y: 216 }, T1: { x: 28, y: 54 }, T2: { x: 150, y: 54 }, T3: { x: 272, y: 54 }, UR: { x: 295, y: 216 }, LR: { x: 295, y: 374 } },
  deck: { x: 122, y: 262, w: 64, h: 90 },
  discard: { x: 194, y: 258, w: 70, h: 98 },
  labelY: 362,
  discardArmed: { x: 159, y: 304, w: 72, h: 102 },
};

const HEADER_H = 60;
/** Space reserved under a seat for its tag ("plays next", "+14"). */
const TAG_H = 20;
const NAME_H = 26;

/** Picks the preset whose aspect ratio is closest to the viewport. */
export function pickPreset(vw: number, vh: number): PresetId {
  const r = vh / Math.max(1, vw);
  let best: PresetId = 'tall';
  let bestD = Infinity;
  for (const p of Object.values(PRESETS)) {
    const d = Math.abs(p.H / p.W - r);
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}

export const seatGap = (w: number) => (w <= 26 ? 4 : 5);

export interface SeatLayout {
  side: SeatSide;
  x: number;
  y: number;
  card: Size;
  gap: number;
  cols: number;
  rows: number;
  /** Bounding box of name, cards and tag. */
  box: Rect;
  /** Position of each slot index, relative to the stage. */
  slots: Rect[];
}

export interface TableLayout {
  preset: PresetId;
  /** Stage size in stage pixels (height may exceed the preset when the screen is taller). */
  W: number;
  H: number;
  scale: number;
  /** Offset of the stage inside the viewport, in CSS pixels. */
  offsetX: number;
  offsetY: number;
  ring: Rect;
  deck: Rect;
  discard: Rect;
  discardArmed: Rect;
  labelY: number;
  caption: Rect;
  /** Where the drawn card is shown and how the piles look meanwhile. */
  drawn: { card: Rect; deck: Rect; zone: Rect; labelY: number; inline: boolean };
  /** Large peek panel over the piles. */
  peekPanel: Rect;
  /** Peeked cards are drawn at this fraction of their usual size when the panel is short of room. */
  peekScale: number;
  seats: SeatLayout[];
  hand: { slots: Rect[]; box: Rect; card: Size; cols: number };
  you: { x: number; y: number; w: number };
  promptY: number;
  bar: Rect;
  header: Rect;
  /** Scores and menu buttons: seats keep clear of them. */
  headerButtons: Rect;
  /** Widest a tag under a top seat can be (less than usual when several seats share the top). */
  topTagW: number;
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const union = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};
export const rectsOverlap = overlaps;

/** Slot positions of a seat. Side seats grow columns toward the centre, top seats grow rows downward. */
function seatGeometry(anchor: SeatAnchor, nSlots: number, card: Size, withTag = true): SeatLayout {
  const gap = seatGap(card.w);
  const n = Math.max(nSlots, 1);
  let cols: number;
  let rows: number;
  if (anchor.side === 'top') {
    cols = Math.min(2, n);
    rows = Math.ceil(n / 2);
  } else {
    rows = Math.min(2, n);
    cols = Math.ceil(n / 2);
  }
  cols = Math.max(cols, 2);
  rows = Math.max(rows, 2);
  const blockW = cols * card.w + (cols - 1) * gap;
  const blockH = rows * card.h + (rows - 1) * gap;
  // Right seats keep their outer (right) edge and grow left.
  const baseW = 2 * card.w + gap;
  const x = anchor.side === 'right' ? anchor.x + baseW - blockW : anchor.x;
  const y = anchor.y;
  const slots: Rect[] = [];
  for (let i = 0; i < nSlots; i++) {
    let col: number;
    let row: number;
    if (anchor.side === 'top') {
      col = i % 2;
      row = Math.floor(i / 2);
    } else if (i < 4) {
      // Slots 0..3 fill the 2x2 block row by row; it stays at the outer edge.
      row = Math.floor(i / 2);
      col = anchor.side === 'right' ? cols - 2 + (i % 2) : i % 2;
    } else {
      // Later slots add columns toward the centre.
      row = i % 2;
      col = anchor.side === 'right' ? cols - 1 - Math.floor(i / 2) : Math.floor(i / 2);
    }
    slots.push({ x: x + col * (card.w + gap), y: y + NAME_H + row * (card.h + gap), w: card.w, h: card.h });
  }
  // Tags are hidden while jumping, so they only take room otherwise.
  const box = { x, y, w: blockW, h: NAME_H + blockH + (withTag ? TAG_H : 0) };
  return { side: anchor.side, x, y, card, gap, cols, rows, box, slots };
}

export const TAG_W = 96;
const CAPTION_2_LINES = 34;

/** The seat's cards (and name), without the tag row. */
export function seatCards(g: SeatLayout): Rect {
  return { x: g.box.x, y: g.box.y, w: g.box.w, h: NAME_H + g.rows * g.card.h + (g.rows - 1) * g.gap };
}

/** Room a seat's tag takes: up to TAG_W wide, centred under the seat's outer columns. */
export function tagRect(g: SeatLayout, topW = TAG_W): Rect {
  const c = seatCards(g);
  const w = g.side === 'top' ? topW : TAG_W;
  return { x: tagCenter(g) - w / 2, y: c.y + c.h, w, h: TAG_H };
}

/** Where a seat's tag is centred: under the outer 2 columns for side seats, so extra columns do not push it inward. */
export function tagCenter(s: SeatLayout): number {
  const outer = 2 * s.card.w + s.gap;
  if (s.side === 'left') return s.box.x + outer / 2;
  if (s.side === 'right') return s.box.x + s.box.w - outer / 2;
  return s.box.x + s.box.w / 2;
}

type AnchorName = 'LL' | 'UL' | 'T' | 'UR' | 'LR' | 'T1' | 'T2' | 'T3' | 'TL' | 'TR' | 'TC';
const sideOf = (n: AnchorName): SeatSide => (n === 'LL' || n === 'UL' ? 'left' : n === 'UR' || n === 'LR' ? 'right' : 'top');

/** Which anchors opponents use, in turn order after you (the next player first). */
export function anchorsFor(opponents: number): AnchorName[] {
  switch (opponents) {
    case 1:
      return ['TC'];
    case 2:
      return ['UL', 'UR'];
    case 3:
      return ['UL', 'T', 'UR'];
    case 4:
      return ['LL', 'UL', 'UR', 'LR'];
    case 5:
      return ['LL', 'UL', 'T', 'UR', 'LR'];
    case 6:
      return ['LL', 'UL', 'TL', 'TR', 'UR', 'LR'];
    default:
      return ['LL', 'UL', 'T1', 'T2', 'T3', 'UR', 'LR'];
  }
}

interface Crowd {
  anchors: Partial<Record<AnchorName, { x: number; y: number }>>;
  card: Size;
  deck: Rect;
  discard: Rect;
  labelY: number;
  discardArmed: Rect;
}

/** Anchors and piles for many opponents (6 or 7). */
function crowd(p: Preset, armed: boolean): Crowd {
  const card = armed ? p.cardArmed : p.card;
  const gap = seatGap(card.w);
  const blockW = 2 * card.w + gap;
  if (p.id === 'tall') {
    const src = armed ? EIGHT_TALL.armed : EIGHT_TALL.seats;
    const spread = src.T2.x - src.T1.x;
    const cx = src.T2.x + blockW / 2;
    return {
      anchors: { ...src, TL: { x: Math.round(cx - spread / 2 - blockW / 2), y: src.T2.y }, TR: { x: Math.round(cx + spread / 2 - blockW / 2), y: src.T2.y } },
      card,
      deck: EIGHT_TALL.deck,
      discard: EIGHT_TALL.discard,
      labelY: EIGHT_TALL.labelY,
      discardArmed: EIGHT_TALL.discardArmed,
    };
  }
  const six = armed ? p.seatsArmed : p.seats;
  const k = p.card.w / PRESETS.tall.card.w;
  const margin = armed ? six.LL.x : Math.max(4, six.LL.x - 4);
  const rightX = p.W - margin - blockW;
  // Three seats across the top reach the header buttons, so they start below them.
  const topY = Math.max(six.T.y - 2, HEADER_H - 6);
  // Three top seats spread to fill the width between the side seats.
  const spread = Math.min(blockW + 17 * k, (p.W - 2 * margin - blockW) / 2);
  const cx = p.W / 2;
  const tAt = (i: number) => ({ x: Math.round(cx + (i - 1) * spread - blockW / 2), y: topY });
  // Piles: this preset's 6 player piles, moved and resized the way the tall preset does it.
  const T = PRESETS.tall;
  const like = (six6: Rect, tall6: Rect, tall8: Rect): Rect => {
    const r = tall8.w / tall6.w;
    const w = Math.round(six6.w * r);
    const h = Math.round(six6.h * r);
    const cx6 = six6.x + six6.w / 2 + (tall8.x + tall8.w / 2 - (tall6.x + tall6.w / 2)) * k;
    const cy6 = six6.y + six6.h / 2 + (tall8.y + tall8.h / 2 - (tall6.y + tall6.h / 2)) * k;
    return { x: Math.round(cx6 - w / 2), y: Math.round(cy6 - h / 2), w, h };
  };
  return {
    anchors: {
      LL: { x: margin, y: six.LL.y },
      UL: { x: margin, y: six.UL.y },
      UR: { x: rightX, y: six.UR.y },
      LR: { x: rightX, y: six.LR.y },
      T1: tAt(0),
      T2: tAt(1),
      T3: tAt(2),
      TL: tAt(0.5),
      TR: tAt(1.5),
    },
    card,
    deck: like(p.deck, T.deck, EIGHT_TALL.deck),
    discard: like(p.discard, T.discard, EIGHT_TALL.discard),
    labelY: Math.round(p.labelY + (EIGHT_TALL.labelY - T.labelY) * k),
    discardArmed: like(p.discardArmed, T.discardArmed, EIGHT_TALL.discardArmed),
  };
}

export interface LayoutInput {
  vw: number;
  vh: number;
  /** Number of slots of each opponent, in turn order after you. */
  opponents: number[];
  /** Number of slots in your hand. */
  hand: number;
  armed: boolean;
}

/**
 * Computes the whole table layout for a viewport.
 * @param input Viewport size (CSS px), opponents' slot counts in seat order, your slot count, jump armed.
 * @returns Stage scale and every rectangle in stage pixels.
 */
export function tableLayout(input: LayoutInput): TableLayout {
  const p = PRESETS[pickPreset(input.vw, input.vh)];
  const scale = Math.min(input.vw / p.W, input.vh / p.H);
  const W = p.W;
  // Use all the height we get: header stays on top, the bottom zone sticks to the bottom.
  const H = Math.max(p.H, Math.floor(input.vh / scale));
  const extra = H - p.H;
  const dyTable = Math.round(extra / 2);
  const dyBottom = extra;
  const offsetX = Math.max(0, (input.vw - W * scale) / 2);
  const offsetY = Math.max(0, (input.vh - H * scale) / 2);
  const armed = input.armed;
  const nOpp = input.opponents.length;
  const many = nOpp >= 6;

  let deck = p.deck;
  let discard = p.discard;
  let labelY = p.labelY;
  let discardArmed = p.discardArmed;
  let card = armed ? p.cardArmed : p.card;
  const anchorPos: Partial<Record<AnchorName, { x: number; y: number }>> = { ...(armed ? p.seatsArmed : p.seats) };
  if (many) {
    const c = crowd(p, armed);
    Object.assign(anchorPos, c.anchors);
    deck = c.deck;
    discard = c.discard;
    labelY = c.labelY;
    discardArmed = c.discardArmed;
    card = c.card;
  }
  // Two players: the only opponent sits top centre with bigger cards.
  let tcCard = card;
  if (nOpp === 1) {
    const k = p.card.w / PRESETS.tall.card.w;
    const base = { w: Math.round(48 * k), h: Math.round(66 * k) };
    tcCard = armed ? { w: Math.round((base.w * p.cardArmed.w) / p.card.w), h: Math.round((base.h * p.cardArmed.h) / p.card.h) } : base;
    const bw = 2 * tcCard.w + seatGap(tcCard.w);
    anchorPos.TC = { x: Math.round((W - bw) / 2), y: armed ? 50 * k : 52 * k };
  }

  const shift = (r: Rect, dy = dyTable): Rect => ({ ...r, y: r.y + dy });
  deck = shift(deck);
  discard = shift(discard);
  discardArmed = shift(discardArmed);
  labelY += dyTable;
  const ring = shift(p.ring);

  const pileTop = Math.min(deck.y, discard.y);
  const caption: Rect = { x: Math.round(W / 2 - 104), y: pileTop - 28, w: 208, h: 24 };

  // Your hand: 2 rows, more columns to the right. Shrink when the columns do not fit.
  const handBox0 = { ...p.hand, y: p.hand.y + dyBottom };
  const nHand = Math.max(1, input.hand);
  const cols = Math.max(2, Math.ceil(nHand / 2));
  // A lower right seat that reaches down beside the hand keeps room for its tag (wider than its cards).
  const lr = anchorsFor(nOpp).includes('LR') ? anchorPos.LR : undefined;
  const lrBottom = lr ? lr.y + dyTable + NAME_H + 2 * card.h + seatGap(card.w) + TAG_H : 0;
  // Tags are up to 80 wide, centred on the seat; the hand outline adds 12 around the cards.
  const lrTagLeft = lr ? lr.x + (2 * card.w + seatGap(card.w)) / 2 - 40 : W;
  const rightLimit = lr && lrBottom > handBox0.y - 10 ? Math.min(W - 16, Math.floor(lrTagLeft - 14)) : W - 16;
  const avail = rightLimit - handBox0.x;
  let hw = handBox0.w;
  if (cols * hw + (cols - 1) * handBox0.gx > avail) hw = Math.floor((avail - (cols - 1) * handBox0.gx) / cols);
  const hh = Math.round((hw * handBox0.h) / handBox0.w);
  const handSlots: Rect[] = [];
  for (let i = 0; i < input.hand; i++) {
    const col = i < 4 ? i % 2 : Math.floor(i / 2);
    const row = i < 4 ? Math.floor(i / 2) : i % 2;
    handSlots.push({ x: handBox0.x + col * (hw + handBox0.gx), y: handBox0.y + row * (hh + handBox0.gy), w: hw, h: hh });
  }
  const handBox = { x: handBox0.x - 12, y: handBox0.y - 10, w: cols * hw + (cols - 1) * handBox0.gx + 24, h: 2 * hh + handBox0.gy + 20 };

  // Seats: place, then shrink any seat that runs into the piles, the caption, the hand or another seat.
  const anchors = anchorsFor(nOpp).slice(0, nOpp);
  const pileArea = union([
    armed ? discardArmed : union([deck, discard]),
    { x: deck.x, y: labelY, w: discard.x + discard.w - deck.x, h: 16 },
    armed ? { x: discardArmed.x, y: discardArmed.y - 20, w: discardArmed.w, h: 20 } : caption,
  ]);
  const headerButtons: Rect = { x: W - 104, y: 0, w: 104, h: 54 };
  // The hand plus the label row above it ("8 is worth 0").
  const handLabelBox: Rect = { ...handBox, y: handBox.y - 16, h: handBox.h + 16 };
  const youBox: Rect = { x: p.you.x, y: p.you.y + dyBottom, w: Math.max(60, handBox.x - p.you.x - 6), h: 48 };
  // Seats across the top share the room between their centres for their tags.
  const topCentres = anchors.filter((n) => sideOf(n) === 'top').map((n) => anchorPos[n]!.x + (2 * card.w + seatGap(card.w)) / 2).sort((a, b) => a - b);
  let topTagW = TAG_W;
  for (let k = 1; k < topCentres.length; k++) topTagW = Math.min(topTagW, Math.floor(topCentres[k]! - topCentres[k - 1]! - 4));
  // Seats are placed one by one and each shrinks until it is clear of the ones before it, so the later seat gives way.
  // Lower side seats always go first; then the upper side seats and the top row are tried in both orders, and the
  // order that keeps the smallest card largest wins.
  const placeSeats = (topFirst: boolean): SeatLayout[] => {
    const placed: SeatLayout[] = [];
    const seats: SeatLayout[] = new Array(anchors.length);
    const rank = (n: AnchorName) => (n === 'LL' || n === 'LR' ? 0 : n === 'UL' || n === 'UR' ? (topFirst ? 2 : 1) : topFirst ? 1 : 2);
    const order = anchors.map((name, i) => ({ name, i })).sort((a, b) => rank(a.name) - rank(b.name));
    for (const { name, i } of order) {
      const a = anchorPos[name]!;
      const side = sideOf(name);
      const base = name === 'TC' ? tcCard : card;
      const anchor = { x: a.x, y: a.y + dyTable, side };
      let size = base;
      let s = seatGeometry(anchor, input.opponents[i]!, size, !armed);
      // The tag row only has to stay clear of other seats and the hand, so piles are tested without it.
      // The tag can be wider than a narrow seat, so it is tested as its own rect (seat tags may touch each other: they clip).
      const tagOf = (g: SeatLayout): Rect[] => (armed ? [] : [tagRect(g, topTagW)]);
      const blocked = (g: SeatLayout) =>
        overlaps(seatCards(g), pileArea) ||
        g.box.x < 0 ||
        g.box.x + g.box.w > W ||
        [seatCards(g), ...tagOf(g)].some((r) => overlaps(r, handLabelBox) || overlaps(r, youBox) || overlaps(r, headerButtons)) ||
        placed.some((o) => overlaps(seatCards(g), seatCards(o)) || tagOf(g).some((t) => overlaps(t, seatCards(o))) || tagOf(o).some((t) => overlaps(t, seatCards(g))));
      while (blocked(s) && size.w > 14) {
        const w = size.w - 1;
        size = { w, h: Math.round((w * base.h) / base.w) };
        // Right seats keep their outer edge, top seats their centre.
        const ax = side === 'right' ? a.x + (2 * base.w + seatGap(base.w)) - (2 * w + seatGap(w)) : side === 'top' ? a.x + (base.w - w) : a.x;
        s = seatGeometry({ ...anchor, x: ax }, input.opponents[i]!, size, !armed);
      }
      placed.push(s);
      seats[i] = s;
    }
    return seats;
  };
  const minCard = (ss: SeatLayout[]) => Math.min(...ss.map((g) => g.card.w));
  const upperFirst = placeSeats(false);
  const topFirst = anchors.some((n) => sideOf(n) === 'top') ? placeSeats(true) : upperFirst;
  const seats = minCard(topFirst) > minCard(upperFirst) ? topFirst : upperFirst;

  // The caption sits above the piles unless a seat (with its tag) reaches down there; then it goes under the pile labels.
  let captionBox = caption;
  const seatRects = seats.flatMap((g) => [seatCards(g), ...(armed ? [] : [tagRect(g, topTagW)])]);
  if (seatRects.some((r) => overlaps(r, caption))) captionBox = { ...caption, y: labelY + 22, h: CAPTION_2_LINES };
  // Keep it between the side seats at its height, so long lines wrap instead of running under their cards.
  {
    let left = captionBox.x;
    let right = captionBox.x + captionBox.w;
    for (const r of seatRects) {
      if (r.y >= captionBox.y + captionBox.h || r.y + r.h <= captionBox.y) continue;
      if (r.x + r.w / 2 < W / 2) left = Math.max(left, r.x + r.w + 6);
      else right = Math.min(right, r.x - 6);
    }
    captionBox = { ...captionBox, x: left, w: Math.max(0, right - left) };
  }

  // Drawn card: below the piles when there is room, otherwise in the pile row.
  const below = { top: labelY + 22, bottom: handBox.y - 6 };
  const dh = Math.min(Math.round(discard.h * 1.18), below.bottom - below.top);
  let drawn: TableLayout['drawn'];
  if (dh >= discard.h * 0.9) {
    const dw = Math.round((dh * discard.w) / discard.h);
    const deckSmall = { w: Math.round(deck.w * 0.77), h: Math.round(deck.h * 0.77) };
    drawn = {
      card: { x: Math.round(W / 2 - dw / 2), y: below.top + 4, w: dw, h: dh },
      deck: { x: deck.x, y: deck.y, w: deckSmall.w, h: deckSmall.h },
      zone: { x: discard.x - 8, y: discard.y - 7, w: discard.w + 18, h: discard.h - 2 },
      labelY: below.top - 18,
      inline: false,
    };
  } else {
    const dw = discard.w;
    const cx = Math.round(W / 2 - dw / 2);
    const small = { w: Math.round(deck.w * 0.7), h: Math.round(deck.h * 0.7) };
    drawn = {
      card: { x: cx, y: discard.y, w: dw, h: discard.h },
      deck: { x: cx - 6 - small.w, y: discard.y + Math.round((discard.h - small.h) / 2), w: small.w, h: small.h },
      zone: { x: cx + dw + 6, y: discard.y, w: dw, h: discard.h },
      labelY,
      inline: true,
    };
  }

  const pw = Math.round(Math.min(W - 140, discard.w * 1.4 + 20));
  // Panel = cards plus 62 (border, padding, title, gaps, timer). Its cards shrink when the room below the seats is short.
  const cardW1 = Math.min(pw - 40, discard.w * 1.06);
  const cardW2 = (pw - 36) / 2;
  const cardH0 = (Math.max(cardW1, cardW2) * discard.h) / discard.w;
  const PEEK_EXTRA = 62;
  let peekPanel = { x: Math.round(W / 2 - pw / 2), y: pileTop - 28, w: pw, h: Math.ceil(cardH0 + PEEK_EXTRA) };
  for (const r of seats.map((g) => union([seatCards(g), tagRect(g, topTagW)]))) {
    if (overlaps(r, peekPanel)) peekPanel = { ...peekPanel, y: r.y + r.h + 4 };
  }
  const room = handBox.y - 4 - peekPanel.y;
  const peekScale = Math.min(1, (room - PEEK_EXTRA) / cardH0);
  peekPanel = { ...peekPanel, h: Math.ceil(cardH0 * peekScale + PEEK_EXTRA) };

  return {
    preset: p.id,
    W,
    H,
    scale,
    offsetX,
    offsetY,
    ring,
    deck,
    discard,
    discardArmed,
    labelY,
    caption: captionBox,
    drawn,
    peekPanel,
    peekScale,
    seats,
    hand: { slots: handSlots, box: handBox, card: { w: hw, h: hh }, cols },
    you: { x: p.you.x, y: p.you.y + dyBottom, w: Math.max(60, handBox.x - p.you.x - 6) },
    promptY: p.promptY + dyBottom,
    bar: { x: 16, y: p.bar.y + dyBottom, w: W - 32, h: p.bar.h },
    header: { x: 0, y: 0, w: W, h: HEADER_H },
    headerButtons,
    topTagW,
  };
}
