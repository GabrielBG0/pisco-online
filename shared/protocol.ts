import { DEFAULT_SETTINGS, LIMITS, NAME_MAX, ROOM_CODE_LENGTH, ROOM_CODE_LETTERS } from './constants';
import type { ClientAction, PlayerView, Settings, SlotRef, GameEvent } from './types';

export type HostCmd = 'skipTurn' | 'forceNext' | 'endGame' | 'playAgain' | 'lobby';

export type ClientMsg =
  | { type: 'auth'; token: string }
  | { type: 'createRoom'; name: string }
  | { type: 'joinRoom'; code: string; name: string }
  | { type: 'rejoin'; token: string }
  | { type: 'setSettings'; settings: Partial<Settings> }
  | { type: 'startGame' }
  | { type: 'action'; action: ClientAction }
  | { type: 'host'; cmd: HostCmd }
  | { type: 'kick'; playerId: string }
  | { type: 'leave' }
  | { type: 'ping' };

export interface RoomPlayerInfo {
  id: string;
  name: string;
  connected: boolean;
}

export type ServerMsg =
  | { type: 'authed'; username: string }
  | { type: 'hello'; token: string; playerId: string }
  | { type: 'room'; code: string; players: RoomPlayerInfo[]; settings: Settings; hostId: string; started: boolean }
  | { type: 'view'; view: PlayerView }
  | { type: 'peek'; refs: SlotRef[]; cards: import('./types').Card[]; durationMs: number; initial: boolean }
  | { type: 'event'; event: GameEvent }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong' };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isIdx = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 1000;
const isStr = (x: unknown, max = 64): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;

/**
 * Cleans a display name: strips control characters, collapses spaces, trims, caps length.
 * @param raw Untrusted input.
 * @returns Clean name or empty string.
 */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
}

/**
 * Normalizes a room code typed by a user.
 * @param raw Untrusted input.
 * @returns Uppercase code or empty string when it cannot be valid.
 */
export function cleanCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const c = raw.trim().toUpperCase();
  if (c.length !== ROOM_CODE_LENGTH) return '';
  for (const ch of c) if (!ROOM_CODE_LETTERS.includes(ch)) return '';
  return c;
}

function clamp(n: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

/**
 * Validates a partial settings object against limits.
 * @param patch Untrusted partial settings.
 * @param base Settings to start from.
 * @returns A full, clamped Settings object.
 */
export function normalizeSettings(patch: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const p = isObj(patch) ? patch : {};
  const out: Settings = { ...base };
  if ('loseThreshold' in p) out.loseThreshold = clamp(p.loseThreshold, LIMITS.loseThreshold, base.loseThreshold);
  if ('continueAfterLoss' in p) out.continueAfterLoss = p.continueAfterLoss === true;
  if ('maxRounds' in p) out.maxRounds = p.maxRounds === null ? null : clamp(p.maxRounds, LIMITS.maxRounds, 10);
  if ('peekSeconds' in p) out.peekSeconds = clamp(p.peekSeconds, LIMITS.peekSeconds, base.peekSeconds);
  if ('finalJumpSeconds' in p) out.finalJumpSeconds = clamp(p.finalJumpSeconds, LIMITS.finalJumpSeconds, base.finalJumpSeconds);
  if ('giveSeconds' in p) out.giveSeconds = clamp(p.giveSeconds, LIMITS.giveSeconds, base.giveSeconds);
  if ('turnTimeoutSeconds' in p)
    out.turnTimeoutSeconds = p.turnTimeoutSeconds === null ? null : clamp(p.turnTimeoutSeconds, LIMITS.turnTimeoutSeconds, 60);
  if ('maxPlayers' in p) out.maxPlayers = clamp(p.maxPlayers, LIMITS.maxPlayers, base.maxPlayers);
  return out;
}

function parseRef(x: unknown): SlotRef | null {
  if (!isObj(x) || !isStr(x.playerId) || !isIdx(x.slot)) return null;
  return { playerId: x.playerId, slot: x.slot };
}

/**
 * Validates an action coming from a client. Server only actions are rejected.
 * @param x Untrusted value.
 * @returns A well formed ClientAction or null.
 */
export function parseClientAction(x: unknown): ClientAction | null {
  if (!isObj(x) || typeof x.type !== 'string') return null;
  switch (x.type) {
    case 'peekInitial':
      if (Array.isArray(x.slots) && x.slots.length === 2 && isIdx(x.slots[0]) && isIdx(x.slots[1]))
        return { type: 'peekInitial', slots: [x.slots[0], x.slots[1]] };
      return null;
    case 'drawDeck':
    case 'discardDrawn':
    case 'callStop':
    case 'ackRound':
      return { type: x.type };
    case 'takeDiscard':
    case 'swapDrawn':
    case 'giveCard':
      return isIdx(x.slot) ? { type: x.type, slot: x.slot } : null;
    case 'powerLook': {
      if (!Array.isArray(x.targets) || x.targets.length < 1 || x.targets.length > 2) return null;
      const refs = x.targets.map(parseRef);
      if (refs.some((r) => !r)) return null;
      return { type: 'powerLook', targets: refs as SlotRef[] };
    }
    case 'powerSwap': {
      if (x.skip === true) return { type: 'powerSwap', skip: true };
      const first = parseRef(x.first);
      const second = parseRef(x.second);
      if (!first || !second) return null;
      return { type: 'powerSwap', first, second };
    }
    case 'jump': {
      const target = parseRef(x.target);
      if (!target || typeof x.expectedVersion !== 'number' || !Number.isInteger(x.expectedVersion)) return null;
      return { type: 'jump', target, expectedVersion: x.expectedVersion };
    }
    default:
      return null;
  }
}

const HOST_CMDS: HostCmd[] = ['skipTurn', 'forceNext', 'endGame', 'playAgain', 'lobby'];

/**
 * Validates any client message.
 * @param x Parsed JSON, untrusted.
 * @returns A well formed ClientMsg or null.
 */
export function parseClientMsg(x: unknown): ClientMsg | null {
  if (!isObj(x) || typeof x.type !== 'string') return null;
  switch (x.type) {
    case 'createRoom': {
      const name = cleanName(x.name);
      return name ? { type: 'createRoom', name } : null;
    }
    case 'joinRoom': {
      const name = cleanName(x.name);
      const code = cleanCode(x.code);
      return name && code ? { type: 'joinRoom', code, name } : null;
    }
    case 'auth':
      return isStr(x.token, 128) ? { type: 'auth', token: x.token } : null;
    case 'rejoin':
      return isStr(x.token, 128) ? { type: 'rejoin', token: x.token } : null;
    case 'setSettings':
      return isObj(x.settings) ? { type: 'setSettings', settings: x.settings as Partial<Settings> } : null;
    case 'startGame':
    case 'leave':
    case 'ping':
      return { type: x.type };
    case 'action': {
      const action = parseClientAction(x.action);
      return action ? { type: 'action', action } : null;
    }
    case 'host':
      return HOST_CMDS.includes(x.cmd as HostCmd) ? { type: 'host', cmd: x.cmd as HostCmd } : null;
    case 'kick':
      return isStr(x.playerId) ? { type: 'kick', playerId: x.playerId } : null;
    default:
      return null;
  }
}
