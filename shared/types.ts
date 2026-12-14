/** Shared types for the Pisco rules engine, server and client. No logic lives here. */

export type Suit = 'S' | 'H' | 'D' | 'C';

/** A physical card. `id` is a unique instance id in 0..51 (suitIndex * 13 + rank - 1). Rank is 1 (Ace) to 13 (King). */
export interface Card {
  id: number;
  rank: number;
  suit: Suit;
}

export interface Settings {
  /** Cumulative score at which a player loses (inclusive). */
  loseThreshold: number;
  /** Continue mode: nobody sits out, game ends only by host or maxRounds. */
  continueAfterLoss: boolean;
  /** Optional cap on the number of rounds. */
  maxRounds: number | null;
  /** Seconds a peek stays visible. */
  peekSeconds: number;
  /** Seconds left to jump in after the last turn of a round, restarted by every card that lands. */
  finalJumpSeconds: number;
  /** Seconds a jumper has to pick the card to give. */
  giveSeconds: number;
  /** Optional per turn timer in seconds (null = off). Handled by the server. */
  turnTimeoutSeconds: number | null;
  /** Maximum players in the room (2 to 8). */
  maxPlayers: number;
}

export type Phase =
  | 'LOBBY'
  | 'INITIAL_PEEK'
  | 'AWAIT_ACTION'
  | 'HOLDING_DRAWN'
  | 'POWER_PENDING'
  | 'FINAL_TURNS'
  | 'LAST_CALL'
  | 'ROUND_END'
  | 'GAME_END';

export interface SlotRef {
  playerId: string;
  slot: number;
}

export interface Slot {
  card: Card | null;
  /** Incremented every time the slot content changes. Used to reject stale jump claims. */
  version: number;
}

export interface PlayerState {
  id: string;
  slots: Slot[];
  /** Cumulative score over finished rounds. */
  score: number;
  /** Round number in which the player crossed the threshold, or null. */
  lostAtRound: number | null;
  /** Initial peek choice for the current round. */
  peek: { slots: [number, number]; atMs: number } | null;
  /** Ready for the next round. */
  acked: boolean;
}

export interface PendingGive {
  id: number;
  giver: string;
  receiver: string;
  /** The receiver's emptied slot that the given card will fill. */
  slot: number;
  deadlineMs: number;
}

export interface Reveal {
  ref: SlotRef;
  cardId: number;
  untilMs: number;
}

export interface PowerState {
  kind: 'Q' | 'J' | 'K';
  stage: 'look' | 'swap';
  looked: { ref: SlotRef; version: number }[];
}

export interface RoundResult {
  round: number;
  totals: Record<string, number>;
  winners: string[];
  hands: Record<string, (Card | null)[]>;
  /** Player who called Stop, null when the round ended by deck exhaustion. */
  stopCaller: string | null;
  /** Players who crossed the threshold in this round. */
  newlyLost: string[];
}

export interface LogEntry {
  seq: number;
  /** Message code, rendered by the client (see client i18n). */
  code: string;
  a?: string;
  b?: string;
  c?: string;
  /** Only ever a card that is public (landed on the discard pile or was revealed). */
  card?: Card;
  n?: number;
  ok?: boolean;
}

export interface GameState {
  settings: Settings;
  phase: Phase;
  round: number;
  /** Seat order, clockwise = increasing index. */
  players: PlayerState[];
  /** Draw deck, top is the last element. */
  deck: Card[];
  /** Discard pile, top is the last element. */
  discard: Card[];
  /** Card drawn by the active player and not yet resolved. */
  held: Card | null;
  activeId: string;
  firstId: string;
  stopCaller: string | null;
  finalTurnsLeft: string[];
  power: PowerState | null;
  /** When the last chance to jump ends, only set in LAST_CALL. */
  lastCallUntilMs: number | null;
  pendingGives: PendingGive[];
  reveals: Reveal[];
  lastRound: RoundResult | null;
  firstLossRound: number | null;
  log: LogEntry[];
  logSeq: number;
  giveSeq: number;
  /** Incremented at the start of every turn and round, used by the server turn timer. */
  turnSeq: number;
}

export type Action =
  | { type: 'peekInitial'; slots: [number, number] }
  | { type: 'drawDeck' }
  | { type: 'takeDiscard'; slot: number }
  | { type: 'swapDrawn'; slot: number }
  | { type: 'discardDrawn' }
  | { type: 'powerLook'; targets: SlotRef[] }
  | { type: 'powerSwap'; first: SlotRef; second: SlotRef }
  | { type: 'powerSwap'; skip: true }
  | { type: 'callStop' }
  | { type: 'jump'; target: SlotRef; expectedVersion: number }
  | { type: 'giveCard'; slot: number }
  | { type: 'ackRound' }
  // Server only (never accepted from clients):
  | { type: 'tick' }
  /** `timedOut` when the turn timer ran out (logged as timedOut), otherwise a host skip (logged as skipped). */
  | { type: 'skipTurn'; timedOut?: boolean }
  | { type: 'endGame' }
  | { type: 'forceNextRound' };

export type ClientAction = Exclude<
  Action,
  { type: 'tick' } | { type: 'skipTurn' } | { type: 'endGame' } | { type: 'forceNextRound' }
>;

export interface ActionError {
  code: string;
  message: string;
  /** Silent errors (lost races) are not shown to players. */
  silent?: boolean;
}

export type GameEvent =
  | { type: 'log'; entry: LogEntry }
  | {
      type: 'peek';
      /** Private: deliver only to this player. */
      to: string;
      refs: SlotRef[];
      cards: Card[];
      durationMs: number;
      expiresAtMs: number;
      initial: boolean;
    }
  | { type: 'jumpResult'; actor: string; target: SlotRef; ok: boolean; card: Card }
  | { type: 'turn'; playerId: string }
  | { type: 'roundEnd' }
  | { type: 'gameEnd' };

export interface SlotView {
  state: 'empty' | 'down' | 'up';
  version: number;
  /** Present only when state is 'up'. */
  card?: Card;
}

export interface PlayerViewPlayer {
  id: string;
  score: number;
  lostAtRound: number | null;
  slots: SlotView[];
  cardCount: number;
  stopCalled: boolean;
  /** Finished the initial peek choice. */
  peeked: boolean;
  /** Ready for the next round. */
  acked: boolean;
}

export interface Standing {
  playerId: string;
  score: number;
  lostAtRound: number | null;
  rank: number;
}

export interface PlayerView {
  you: string;
  serverNowMs: number;
  phase: Phase;
  round: number;
  settings: Settings;
  players: PlayerViewPlayer[];
  activeId: string;
  stopCaller: string | null;
  deckCount: number;
  discardCount: number;
  discardTop: Card | null;
  /** Someone holds a drawn card (face down for everyone but the holder). */
  holding: boolean;
  /** The drawn card, only for the active player. */
  held: Card | null;
  lastCallUntilMs: number | null;
  /**
   * When the active player's turn timer runs out (server time), or null with no timer.
   * The engine has no timers: viewFor leaves it null and the server fills it in. Clients must
   * also cope with it missing (older servers).
   */
  turnDeadlineMs: number | null;
  pendingGives: PendingGive[];
  /** Power in progress. `looked` only for the acting player, and only refs, never values. */
  power: { kind: 'Q' | 'J' | 'K'; stage: 'look' | 'swap'; looked: SlotRef[] } | null;
  reveals: { ref: SlotRef; card: Card; untilMs: number }[];
  lastRound: RoundResult | null;
  firstLossRound: number | null;
  standings: Standing[] | null;
  log: LogEntry[];
}
