/**
 * Pisco rules engine. Pure functions only: no I/O, no timers, no hidden randomness.
 * Every function returns new state and never mutates its inputs.
 * Time is always passed in as `nowMs` (epoch milliseconds). Settings use seconds (peekSeconds,
 * giveSeconds, finalJumpSeconds).
 */
import { INITIAL_PEEK_COUNT, LOG_LIMIT, MIN_PLAYERS, SLOTS_PER_HAND, WRONG_JUMP_REVEAL_MS } from './constants';
import { cardPoints, makeDeck, scoreHand, shuffle } from './cards';
import type {
  Action,
  ActionError,
  Card,
  GameEvent,
  GameState,
  LogEntry,
  PlayerState,
  PlayerView,
  PlayerViewPlayer,
  Settings,
  SlotRef,
  SlotView,
  Standing,
} from './types';

export { cardPoints, scoreHand };

type Ctx = { s: GameState; events: GameEvent[]; now: number; rng: () => number };

const fail = (code: string, message: string, silent = false): ActionError => ({ code, message, silent });

// ---------------------------------------------------------------------------
// Small helpers (operate on a private draft, never on caller state)
// ---------------------------------------------------------------------------

const getPlayer = (s: GameState, id: string): PlayerState | undefined => s.players.find((p) => p.id === id);
const awaiting = (s: GameState) => s.phase === 'AWAIT_ACTION' || s.phase === 'FINAL_TURNS';
const inPlay = (s: GameState) =>
  s.phase === 'AWAIT_ACTION' || s.phase === 'FINAL_TURNS' || s.phase === 'HOLDING_DRAWN' || s.phase === 'POWER_PENDING' || s.phase === 'LAST_CALL';
const cardCount = (p: PlayerState) => p.slots.filter((x) => x.card).length;
const topDiscard = (s: GameState): Card | null => s.discard[s.discard.length - 1] ?? null;
const validIndex = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 1000;

function log(c: Ctx, entry: Omit<LogEntry, 'seq'>) {
  const e: LogEntry = { seq: ++c.s.logSeq, ...entry };
  c.s.log.push(e);
  if (c.s.log.length > LOG_LIMIT) c.s.log.splice(0, c.s.log.length - LOG_LIMIT);
  c.events.push({ type: 'log', entry: e });
}

function reservedSlot(s: GameState, playerId: string, slot: number): boolean {
  return s.pendingGives.some((g) => g.receiver === playerId && g.slot === slot);
}

/** Put a card on the discard pile. */
function landOnDiscard(c: Ctx, card: Card) {
  c.s.discard.push(card);
  if (c.s.phase === 'LAST_CALL') restartLastCall(c);
}

/** (Re)starts the countdown for jumping in after the last turn. */
function restartLastCall(c: Ctx) {
  c.s.lastCallUntilMs = c.now + c.s.settings.finalJumpSeconds * 1000;
}

/** Empty slot + penalty placement: first empty slot (not reserved for a give), else a new slot. */
function placeCard(s: GameState, p: PlayerState, card: Card) {
  for (let i = 0; i < p.slots.length; i++) {
    const sl = p.slots[i]!;
    if (!sl.card && !reservedSlot(s, p.id, i)) {
      sl.card = card;
      sl.version++;
      return;
    }
  }
  p.slots.push({ card, version: 0 });
}

function reshuffleInPlace(s: GameState, rng: () => number) {
  if (s.deck.length > 0 || s.discard.length <= 1) return;
  const top = s.discard.pop()!;
  s.deck = shuffle(s.discard, rng);
  s.discard = [top];
}

/** Makes sure the deck has a card. Returns false when impossible. */
function ensureDeck(c: Ctx): boolean {
  reshuffleInPlace(c.s, c.rng);
  return c.s.deck.length > 0;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Creates a new game positioned at the start of round 1 (phase INITIAL_PEEK).
 * @param settings Game settings (copied).
 * @param playerIds Seat order, 2 to 8 unique ids.
 * @param rng Function returning floats in [0, 1), used for first player and shuffle.
 * @returns Fresh GameState. Nothing is mutated.
 */
export function createGame(settings: Settings, playerIds: string[], rng: () => number): GameState {
  if (playerIds.length < MIN_PLAYERS || playerIds.length > 8) throw new Error('Pisco needs 2 to 8 players');
  if (new Set(playerIds).size !== playerIds.length) throw new Error('Duplicate player ids');
  const s: GameState = {
    settings: { ...settings },
    phase: 'INITIAL_PEEK',
    round: 1,
    players: playerIds.map((id) => ({ id, slots: [], score: 0, lostAtRound: null, peek: null, acked: false })),
    deck: [],
    discard: [],
    held: null,
    activeId: playerIds[0]!,
    firstId: playerIds[Math.floor(rng() * playerIds.length)]!,
    stopCaller: null,
    finalTurnsLeft: [],
    power: null,
    lastCallUntilMs: null,
    pendingGives: [],
    reveals: [],
    lastRound: null,
    firstLossRound: null,
    log: [],
    logSeq: 0,
    giveSeq: 0,
    turnSeq: 0,
  };
  dealRound(s, rng);
  return s;
}

/**
 * Reshuffles the discard pile (except its top card) into a new deck when the deck is empty.
 * @param state Current state (not mutated).
 * @param rng Function returning floats in [0, 1).
 * @returns The same state object when nothing is needed, otherwise a new state.
 */
export function reshuffleIfNeeded(state: GameState, rng: () => number): GameState {
  if (state.deck.length > 0 || state.discard.length <= 1) return state;
  const s = structuredClone(state);
  reshuffleInPlace(s, rng);
  return s;
}

/**
 * Applies one action. Never mutates `state`; on error returns the original state and no events.
 * @param state Current state.
 * @param playerId Who acts. Ignored for server only actions (tick, skipTurn, endGame, forceNextRound).
 * @param action What they do.
 * @param nowMs Current time in epoch milliseconds.
 * @param rng Function returning floats in [0, 1), used for reshuffles and automatic gives.
 * @returns New state, events produced (public log entries and private peeks) and an optional error.
 */
export function applyAction(
  state: GameState,
  playerId: string,
  action: Action,
  nowMs: number,
  rng: () => number,
): { state: GameState; events: GameEvent[]; error?: ActionError } {
  const s = structuredClone(state);
  const c: Ctx = { s, events: [], now: nowMs, rng };
  s.reveals = s.reveals.filter((r) => r.untilMs > nowMs);
  const error = handle(c, playerId, action);
  if (error) return { state, events: [], error };
  cleanup(c);
  return { state: s, events: c.events };
}

// ---------------------------------------------------------------------------
// Round lifecycle
// ---------------------------------------------------------------------------

function dealRound(s: GameState, rng: () => number) {
  const deck = shuffle(makeDeck(), rng);
  for (const p of s.players) {
    p.slots = [];
    for (let i = 0; i < SLOTS_PER_HAND; i++) p.slots.push({ card: deck.pop()!, version: 0 });
    p.peek = null;
    p.acked = false;
  }
  s.discard = []; // the first player throws the first card
  s.deck = deck;
  s.held = null;
  s.stopCaller = null;
  s.finalTurnsLeft = [];
  s.power = null;
  s.lastCallUntilMs = null;
  s.pendingGives = [];
  s.reveals = [];
  s.phase = 'INITIAL_PEEK';
  s.activeId = s.firstId;
  s.turnSeq++;
}

function startNextRound(c: Ctx) {
  const s = c.s;
  s.round++;
  const i = s.players.findIndex((p) => p.id === s.firstId);
  s.firstId = s.players[(i + 1) % s.players.length]!.id;
  dealRound(s, c.rng);
}

function maybeStartPlay(c: Ctx) {
  const s = c.s;
  if (s.phase !== 'INITIAL_PEEK') return;
  if (!s.players.every((p) => p.peek)) return;
  const endAt = Math.max(...s.players.map((p) => p.peek!.atMs)) + s.settings.peekSeconds * 1000;
  if (c.now < endAt) return;
  s.phase = 'AWAIT_ACTION';
  s.activeId = s.firstId;
  s.turnSeq++;
  c.events.push({ type: 'turn', playerId: s.activeId });
}

/** Ends the round once the last chance to jump is over. A pending give keeps it open. */
function maybeEndRound(c: Ctx) {
  const s = c.s;
  if (s.phase !== 'LAST_CALL' || s.pendingGives.length || c.now < s.lastCallUntilMs!) return;
  endRound(c, s.stopCaller);
}

function advanceTurn(c: Ctx) {
  const s = c.s;
  s.power = null;
  s.held = null;
  if (s.stopCaller) {
    const next = s.finalTurnsLeft.shift();
    if (!next) {
      s.phase = 'LAST_CALL';
      restartLastCall(c);
      return;
    }
    s.activeId = next;
    s.phase = 'FINAL_TURNS';
  } else {
    const i = s.players.findIndex((p) => p.id === s.activeId);
    s.activeId = s.players[(i + 1) % s.players.length]!.id;
    s.phase = 'AWAIT_ACTION';
  }
  s.turnSeq++;
  c.events.push({ type: 'turn', playerId: s.activeId });
}

function randomOccupied(p: PlayerState, rng: () => number): number | null {
  const idx = p.slots.map((sl, i) => (sl.card ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return null;
  return idx[Math.floor(rng() * idx.length)]!;
}

/** Moves the giver's card into the receiver's reserved slot. */
function executeGive(c: Ctx, giveId: number, slot: number) {
  const s = c.s;
  const g = s.pendingGives.find((x) => x.id === giveId);
  if (!g) return;
  const giver = getPlayer(s, g.giver)!;
  const recv = getPlayer(s, g.receiver)!;
  const from = giver.slots[slot]!;
  const to = recv.slots[g.slot]!;
  to.card = from.card;
  to.version++;
  from.card = null;
  from.version++;
  s.pendingGives = s.pendingGives.filter((x) => x.id !== giveId);
  if (s.phase === 'LAST_CALL') restartLastCall(c);
  log(c, { code: 'gave', a: g.giver, b: g.receiver });
}

function endRound(c: Ctx, stopCaller: string | null) {
  const s = c.s;
  s.lastCallUntilMs = null;
  // Resolve outstanding gives at random so no card is left in limbo.
  for (const g of [...s.pendingGives]) {
    const slot = randomOccupied(getPlayer(s, g.giver)!, c.rng);
    if (slot === null) s.pendingGives = s.pendingGives.filter((x) => x.id !== g.id);
    else executeGive(c, g.id, slot);
  }
  if (s.held) {
    s.discard.push(s.held);
    s.held = null;
  }
  s.power = null;
  s.lastCallUntilMs = null;
  s.reveals = [];

  const totals: Record<string, number> = {};
  const hands: Record<string, (Card | null)[]> = {};
  for (const p of s.players) {
    totals[p.id] = scoreHand(p.slots.map((x) => x.card));
    hands[p.id] = p.slots.map((x) => x.card);
  }
  const best = Math.min(...Object.values(totals));
  const winners = s.players.filter((p) => totals[p.id] === best).map((p) => p.id);
  const newlyLost: string[] = [];
  for (const p of s.players) {
    p.score += totals[p.id]!;
    if (p.lostAtRound === null && p.score >= s.settings.loseThreshold) {
      p.lostAtRound = s.round;
      newlyLost.push(p.id);
      log(c, { code: 'lost', a: p.id, n: s.round });
    }
  }
  if (newlyLost.length && s.firstLossRound === null) s.firstLossRound = s.round;
  s.lastRound = { round: s.round, totals, winners, hands, stopCaller, newlyLost };
  log(c, { code: 'roundEnd', n: s.round });
  const anyLost = s.players.some((p) => p.lostAtRound !== null);
  const maxed = s.settings.maxRounds !== null && s.round >= s.settings.maxRounds;
  if ((!s.settings.continueAfterLoss && anyLost) || maxed) {
    s.phase = 'GAME_END';
    c.events.push({ type: 'gameEnd' });
  } else {
    s.phase = 'ROUND_END';
    c.events.push({ type: 'roundEnd' });
  }
}

/** Housekeeping after every successful action: drop impossible gives and stale looked marks. */
function cleanup(c: Ctx) {
  const s = c.s;
  s.pendingGives = s.pendingGives.filter((g) => cardCount(getPlayer(s, g.giver)!) > 0);
  if (s.phase === 'POWER_PENDING' && s.power && s.power.stage === 'swap') {
    s.power.looked = s.power.looked.filter((l) => {
      const sl = getPlayer(s, l.ref.playerId)?.slots[l.ref.slot];
      return !!sl && !!sl.card && sl.version === l.version;
    });
  }
}

// ---------------------------------------------------------------------------
// Action dispatch
// ---------------------------------------------------------------------------

function handle(c: Ctx, playerId: string, a: Action): ActionError | null {
  const s = c.s;
  switch (a.type) {
    case 'tick':
      maybeStartPlay(c);
      maybeEndRound(c);
      return null;
    case 'endGame':
      if (s.phase === 'LOBBY' || s.phase === 'GAME_END') return fail('BAD_PHASE', 'Game is not running');
      s.phase = 'GAME_END';
      s.held && s.discard.push(s.held);
      s.held = null;
      s.power = null;
      s.lastCallUntilMs = null;
      c.events.push({ type: 'gameEnd' });
      return null;
    case 'forceNextRound':
      if (s.phase !== 'ROUND_END') return fail('BAD_PHASE', 'Not between rounds');
      startNextRound(c);
      return null;
    case 'skipTurn':
      return skipTurn(c, a.timedOut === true);
  }

  const me = getPlayer(s, playerId);
  if (!me) return fail('NO_PLAYER', 'Unknown player');

  switch (a.type) {
    case 'peekInitial':
      return peekInitial(c, me, a.slots);
    case 'ackRound':
      if (s.phase !== 'ROUND_END') return fail('BAD_PHASE', 'Not between rounds');
      me.acked = true;
      if (s.players.every((p) => p.acked)) startNextRound(c);
      return null;
    case 'jump':
      return jump(c, me, a.target, a.expectedVersion);
    case 'giveCard':
      return giveCard(c, me, a.slot);
    case 'callStop':
      return callStop(c, me);
    case 'drawDeck':
      return drawDeck(c, me);
    case 'takeDiscard':
      return takeDiscard(c, me, a.slot);
    case 'swapDrawn':
      return swapDrawn(c, me, a.slot);
    case 'discardDrawn':
      return discardDrawn(c, me);
    case 'powerLook':
      return powerLook(c, me, a.targets);
    case 'powerSwap':
      return powerSwap(c, me, a);
    default:
      return fail('BAD_ACTION', 'Unknown action');
  }
}

function peekInitial(c: Ctx, me: PlayerState, slots: [number, number]): ActionError | null {
  const s = c.s;
  if (s.phase !== 'INITIAL_PEEK') return fail('BAD_PHASE', 'Not the initial peek');
  if (me.peek) return fail('ALREADY_PEEKED', 'You already peeked');
  if (!Array.isArray(slots) || slots.length !== INITIAL_PEEK_COUNT) return fail('BAD_TARGET', 'Pick exactly 2 cards');
  const [x, y] = slots;
  if (!validIndex(x) || !validIndex(y) || x === y) return fail('BAD_TARGET', 'Pick 2 different cards');
  const cx = me.slots[x]?.card;
  const cy = me.slots[y]?.card;
  if (!cx || !cy) return fail('BAD_TARGET', 'Invalid slot');
  me.peek = { slots: [x, y], atMs: c.now };
  const durationMs = s.settings.peekSeconds * 1000;
  c.events.push({
    type: 'peek',
    to: me.id,
    refs: [
      { playerId: me.id, slot: x },
      { playerId: me.id, slot: y },
    ],
    cards: [cx, cy],
    durationMs,
    expiresAtMs: c.now + durationMs,
    initial: true,
  });
  log(c, { code: 'peeked', a: me.id });
  maybeStartPlay(c);
  return null;
}

function callStop(c: Ctx, me: PlayerState): ActionError | null {
  const s = c.s;
  if (s.phase !== 'AWAIT_ACTION') return fail('BAD_PHASE', 'You cannot stop now');
  if (s.activeId !== me.id) return fail('NOT_YOUR_TURN', 'Not your turn');
  if (!topDiscard(s)) return fail('NO_DISCARD', 'Throw the first card before calling Stop');
  s.stopCaller = me.id;
  const i = s.players.findIndex((p) => p.id === me.id);
  s.finalTurnsLeft = [];
  for (let k = 1; k < s.players.length; k++) s.finalTurnsLeft.push(s.players[(i + k) % s.players.length]!.id);
  log(c, { code: 'stop', a: me.id });
  advanceTurn(c);
  return null;
}

function drawDeck(c: Ctx, me: PlayerState): ActionError | null {
  const s = c.s;
  if (!awaiting(s)) return fail('BAD_PHASE', 'You cannot draw now');
  if (s.activeId !== me.id) return fail('NOT_YOUR_TURN', 'Not your turn');
  if (!ensureDeck(c)) {
    // Deck and discard both exhausted: round ends as if Stop was called.
    endRound(c, null);
    return null;
  }
  s.held = s.deck.pop()!;
  s.phase = 'HOLDING_DRAWN';
  log(c, { code: 'drew', a: me.id });
  return null;
}

function takeDiscard(c: Ctx, me: PlayerState, slot: number): ActionError | null {
  const s = c.s;
  if (!awaiting(s)) return fail('BAD_PHASE', 'You cannot take the discard now');
  if (s.activeId !== me.id) return fail('NOT_YOUR_TURN', 'Not your turn');
  const top = topDiscard(s);
  if (!top) return fail('NO_DISCARD', 'Discard pile is empty');
  if (!validIndex(slot) || !me.slots[slot]?.card) return fail('BAD_TARGET', 'Pick one of your cards');
  s.discard.pop();
  const sl = me.slots[slot]!;
  const replaced = sl.card!;
  sl.card = top;
  sl.version++;
  log(c, { code: 'took', a: me.id, card: top });
  landOnDiscard(c, replaced);
  log(c, { code: 'replaced', a: me.id, card: replaced });
  advanceTurn(c);
  return null;
}

function swapDrawn(c: Ctx, me: PlayerState, slot: number): ActionError | null {
  const s = c.s;
  if (s.phase !== 'HOLDING_DRAWN' || !s.held) return fail('BAD_PHASE', 'Nothing to swap');
  if (s.activeId !== me.id) return fail('NOT_YOUR_TURN', 'Not your turn');
  if (!validIndex(slot) || !me.slots[slot]?.card) return fail('BAD_TARGET', 'Pick one of your cards');
  const sl = me.slots[slot]!;
  const replaced = sl.card!;
  sl.card = s.held;
  sl.version++;
  s.held = null;
  landOnDiscard(c, replaced);
  log(c, { code: 'swapped', a: me.id, card: replaced });
  advanceTurn(c);
  return null;
}

function discardDrawn(c: Ctx, me: PlayerState): ActionError | null {
  const s = c.s;
  if (s.phase !== 'HOLDING_DRAWN' || !s.held) return fail('BAD_PHASE', 'Nothing to discard');
  if (s.activeId !== me.id) return fail('NOT_YOUR_TURN', 'Not your turn');
  const card = s.held;
  s.held = null;
  landOnDiscard(c, card);
  log(c, { code: 'discarded', a: me.id, card });
  if (card.rank === 12 || card.rank === 11 || card.rank === 13) {
    s.phase = 'POWER_PENDING';
    s.power = { kind: card.rank === 12 ? 'Q' : card.rank === 11 ? 'J' : 'K', stage: 'look', looked: [] };
  } else {
    advanceTurn(c);
  }
  return null;
}

function powerLook(c: Ctx, me: PlayerState, targets: SlotRef[]): ActionError | null {
  const s = c.s;
  if (s.phase !== 'POWER_PENDING' || !s.power) return fail('BAD_PHASE', 'No power to use');
  if (s.activeId !== me.id) return fail('NOT_YOUR_TURN', 'Not your turn');
  if (s.power.stage !== 'look') return fail('BAD_STAGE', 'Already looked');
  const need = s.power.kind === 'K' ? 2 : 1;
  if (!Array.isArray(targets) || targets.length !== need) return fail('BAD_TARGET', `Pick ${need} card(s)`);
  const keys = new Set<string>();
  const cards: Card[] = [];
  const looked: { ref: SlotRef; version: number }[] = [];
  for (const t of targets) {
    if (!t || typeof t.playerId !== 'string' || !validIndex(t.slot)) return fail('BAD_TARGET', 'Invalid target');
    const key = `${t.playerId}:${t.slot}`;
    if (keys.has(key)) return fail('BAD_TARGET', 'Pick different cards');
    keys.add(key);
    const sl = getPlayer(s, t.playerId)?.slots[t.slot];
    if (!sl || !sl.card) return fail('BAD_TARGET', 'That slot is empty');
    cards.push(sl.card);
    looked.push({ ref: { playerId: t.playerId, slot: t.slot }, version: sl.version });
  }
  const durationMs = s.settings.peekSeconds * 1000;
  c.events.push({
    type: 'peek',
    to: me.id,
    refs: looked.map((l) => l.ref),
    cards,
    durationMs,
    expiresAtMs: c.now + durationMs,
    initial: false,
  });
  for (const l of looked) log(c, { code: 'looked', a: me.id, b: l.ref.playerId });
  s.power.looked = looked;
  const onTable = s.players.reduce((n, p) => n + cardCount(p), 0);
  if (s.power.kind === 'Q' || onTable < 2) advanceTurn(c);
  else s.power.stage = 'swap';
  return null;
}

function powerSwap(
  c: Ctx,
  me: PlayerState,
  a: { type: 'powerSwap'; first: SlotRef; second: SlotRef } | { type: 'powerSwap'; skip: true },
): ActionError | null {
  const s = c.s;
  if (s.phase !== 'POWER_PENDING' || !s.power) return fail('BAD_PHASE', 'No power to use');
  if (s.activeId !== me.id) return fail('NOT_YOUR_TURN', 'Not your turn');
  if ('skip' in a) {
    log(c, { code: 'powerSkipped', a: me.id });
    advanceTurn(c);
    return null;
  }
  if (s.power.stage !== 'swap') return fail('BAD_STAGE', 'Look first');
  // J and K swap any two cards on the table, whether or not they were looked at.
  const { first, second } = a;
  for (const ref of [first, second]) {
    if (!ref || typeof ref.playerId !== 'string' || !validIndex(ref.slot)) return fail('BAD_TARGET', 'Invalid target');
  }
  if (first.playerId === second.playerId && first.slot === second.slot) return fail('BAD_TARGET', 'Pick 2 different cards');
  const x = getPlayer(s, first.playerId)?.slots[first.slot];
  const y = getPlayer(s, second.playerId)?.slots[second.slot];
  if (!x?.card || !y?.card) return fail('BAD_TARGET', 'That slot is empty');
  const tmp = x.card;
  x.card = y.card;
  y.card = tmp;
  x.version++;
  y.version++;
  if (first.playerId === second.playerId) log(c, { code: 'powerSwappedSame', a: me.id, b: first.playerId });
  else log(c, { code: 'powerSwapped', a: me.id, b: first.playerId, c: second.playerId });
  advanceTurn(c);
  return null;
}

function jump(c: Ctx, me: PlayerState, target: SlotRef, expectedVersion: number): ActionError | null {
  const s = c.s;
  if (!inPlay(s)) return fail('JUMP_CLOSED', 'You cannot jump in now', true);
  const top = topDiscard(s);
  if (!top) return fail('JUMP_CLOSED', 'No card to match', true);
  if (!target || typeof target.playerId !== 'string' || !validIndex(target.slot) || !Number.isInteger(expectedVersion)) {
    return fail('BAD_TARGET', 'Invalid target');
  }
  const owner = getPlayer(s, target.playerId);
  const sl = owner?.slots[target.slot];
  if (!owner || !sl || !sl.card || sl.version !== expectedVersion) return fail('STALE', 'Someone got there first', true);
  const own = owner.id === me.id;
  if (!own && cardCount(me) === 0) return fail('NO_CARDS', 'You have no card to give');
  const card = sl.card;
  const ref: SlotRef = { playerId: owner.id, slot: target.slot };
  if (card.rank === top.rank) {
    sl.card = null;
    sl.version++;
    landOnDiscard(c, card);
    log(c, { code: 'jumpOk', a: me.id, b: owner.id, card, ok: true });
    c.events.push({ type: 'jumpResult', actor: me.id, target: ref, ok: true, card });
    if (!own) {
      s.pendingGives.push({
        id: ++s.giveSeq,
        giver: me.id,
        receiver: owner.id,
        slot: target.slot,
        deadlineMs: c.now + s.settings.giveSeconds * 1000,
      });
    }
  } else {
    s.reveals.push({ ref, cardId: card.id, untilMs: c.now + WRONG_JUMP_REVEAL_MS });
    log(c, { code: 'jumpWrong', a: me.id, b: owner.id, card, ok: false });
    c.events.push({ type: 'jumpResult', actor: me.id, target: ref, ok: false, card });
    if (!ensureDeck(c)) {
      endRound(c, null);
      return null;
    }
    placeCard(s, me, s.deck.pop()!);
    log(c, { code: 'penalty', a: me.id });
  }
  return null;
}

function giveCard(c: Ctx, me: PlayerState, slot: number): ActionError | null {
  const s = c.s;
  const g = s.pendingGives.find((x) => x.giver === me.id);
  if (!g) return fail('NO_GIVE', 'Nothing to give');
  if (!validIndex(slot) || !me.slots[slot]?.card) return fail('BAD_TARGET', 'Pick one of your cards');
  executeGive(c, g.id, slot);
  return null;
}

function skipTurn(c: Ctx, timedOut: boolean): ActionError | null {
  const s = c.s;
  if (!inPlay(s)) return fail('BAD_PHASE', 'No turn to skip');
  if (s.phase === 'LAST_CALL') {
    endRound(c, s.stopCaller);
    return null;
  }
  if (s.held) {
    const card = s.held;
    s.held = null;
    landOnDiscard(c, card);
    log(c, { code: 'discarded', a: s.activeId, card });
  }
  log(c, { code: timedOut ? 'timedOut' : 'skipped', a: s.activeId });
  advanceTurn(c);
  return null;
}

// ---------------------------------------------------------------------------
// Standings and views
// ---------------------------------------------------------------------------

/**
 * Final (or current) standings. Default mode orders by lowest score. Continue mode lists players
 * who never lost first (lowest score), then players who lost, later loss round first, then lowest score.
 * Ties share a rank.
 * @param state Game state (not mutated).
 * @returns Standings sorted best first.
 */
export function computeStandings(state: GameState): Standing[] {
  const cont = state.settings.continueAfterLoss;
  const key = (p: PlayerState): number[] =>
    cont ? [p.lostAtRound === null ? 0 : 1, p.lostAtRound === null ? 0 : -p.lostAtRound, p.score] : [p.score];
  const cmp = (x: number[], y: number[]) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
    return 0;
  };
  const sorted = [...state.players].sort((p, q) => cmp(key(p), key(q)));
  return sorted.map((p) => ({
    playerId: p.id,
    score: p.score,
    lostAtRound: p.lostAtRound,
    rank: 1 + sorted.filter((q) => cmp(key(q), key(p)) < 0).length,
  }));
}

/**
 * Builds what one player is allowed to see. Never contains a hidden card value.
 * Peeks are NOT part of the view; they arrive as private one-shot `peek` events.
 * @param state Current state (not mutated).
 * @param playerId The viewer.
 * @param nowMs Current time in epoch milliseconds (used for reveal expiry and the draw gate).
 * @returns A PlayerView safe to send to that player.
 */
export function viewFor(state: GameState, playerId: string, nowMs: number): PlayerView {
  const s = state;
  const showAll = s.phase === 'ROUND_END' || s.phase === 'GAME_END';
  const activeReveals = s.reveals.filter((r) => r.untilMs > nowMs);
  const cardById = new Map<number, Card>();
  for (const p of s.players) for (const sl of p.slots) if (sl.card) cardById.set(sl.card.id, sl.card);

  const players: PlayerViewPlayer[] = s.players.map((p) => {
    const slots: SlotView[] = p.slots.map((sl, i) => {
      if (!sl.card || reservedSlot(s, p.id, i)) return { state: 'empty', version: sl.version };
      if (showAll) return { state: 'up', version: sl.version, card: sl.card };
      const rev = activeReveals.find((r) => r.ref.playerId === p.id && r.ref.slot === i && r.cardId === sl.card!.id);
      if (rev) return { state: 'up', version: sl.version, card: sl.card };
      return { state: 'down', version: sl.version };
    });
    return {
      id: p.id,
      score: p.score,
      lostAtRound: p.lostAtRound,
      slots,
      cardCount: cardCount(p),
      stopCalled: s.stopCaller === p.id,
      peeked: !!p.peek,
      acked: p.acked,
    };
  });

  const isActor = s.activeId === playerId;
  return {
    you: playerId,
    serverNowMs: nowMs,
    phase: s.phase,
    round: s.round,
    settings: s.settings,
    players,
    activeId: s.activeId,
    stopCaller: s.stopCaller,
    deckCount: s.deck.length,
    discardCount: s.discard.length,
    discardTop: topDiscard(s),
    holding: !!s.held,
    held: isActor && s.held ? s.held : null,
    lastCallUntilMs: s.lastCallUntilMs,
    turnDeadlineMs: null,
    pendingGives: s.pendingGives.map((g) => ({ ...g })),
    power: s.power
      ? {
          kind: s.power.kind,
          stage: s.power.stage,
          looked: isActor ? s.power.looked.map((l) => ({ ...l.ref })) : [],
        }
      : null,
    reveals: activeReveals
      .filter((r) => s.players.find((p) => p.id === r.ref.playerId)?.slots[r.ref.slot]?.card?.id === r.cardId)
      .map((r) => ({ ref: r.ref, card: cardById.get(r.cardId)!, untilMs: r.untilMs })),
    lastRound: showAll ? s.lastRound : null,
    firstLossRound: s.firstLossRound,
    standings: s.phase === 'GAME_END' ? computeStandings(s) : null,
    log: s.log.map((e) => ({ ...e })),
  };
}
