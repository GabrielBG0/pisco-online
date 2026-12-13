import type { Settings } from './types';

/** DEFAULT values from the spec. Change them here. */
export const DEFAULT_SETTINGS: Settings = {
  loseThreshold: 60,
  continueAfterLoss: false,
  maxRounds: null,
  peekSeconds: 5,
  finalJumpSeconds: 5,
  giveSeconds: 10,
  turnTimeoutSeconds: null,
  maxPlayers: 6,
};

export const LIMITS = {
  loseThreshold: [10, 500],
  maxRounds: [1, 50],
  peekSeconds: [1, 30],
  finalJumpSeconds: [2, 30],
  giveSeconds: [3, 60],
  turnTimeoutSeconds: [10, 300],
  maxPlayers: [2, 8],
} as const;

export const MIN_PLAYERS = 2;
export const SLOTS_PER_HAND = 4;
export const INITIAL_PEEK_COUNT = 2;
/** How long a wrong jump shows the targeted card to everyone. */
export const WRONG_JUMP_REVEAL_MS = 3000;
/** Max log entries kept in the state. */
export const LOG_LIMIT = 30;
/** Room code alphabet: uppercase letters without I and O. */
export const ROOM_CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;
export const NAME_MAX = 16;
