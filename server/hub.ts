/**
 * Rooms, sockets, timers. The pure engine lives in shared/; everything with time or I/O lives here.
 */
import { randomBytes, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import { applyAction, createGame, viewFor } from '../shared/engine';
import { DEFAULT_SETTINGS, MIN_PLAYERS, ROOM_CODE_LENGTH, ROOM_CODE_LETTERS } from '../shared/constants';
import { normalizeSettings, parseClientMsg, type ClientMsg, type RoomPlayerInfo, type ServerMsg } from '../shared/protocol';
import type { Action, GameEvent, GameState, Settings } from '../shared/types';

export const ROOM_IDLE_MS = 6 * 60 * 60 * 1000;
export const HEARTBEAT_MS = 15_000;
export const DEAD_AFTER_MS = 40_000;
/** Grace for players who never picked their initial peek cards (for example disconnected). */
const AUTO_PEEK_AFTER_MS = 25_000;
const RATE_PER_SEC = 25;
const RATE_BURST = 40;

interface RoomPlayer {
  id: string;
  name: string;
  token: string;
  conn: Conn | null;
  /** Account that owns this seat (only when login is enabled). */
  userId?: number;
}

interface Conn {
  ws: WebSocket;
  roomCode: string | null;
  playerId: string | null;
  lastSeen: number;
  tokens: number;
  tokenAt: number;
  user: { id: number; username: string } | null;
}

interface Room {
  code: string;
  hostId: string;
  players: RoomPlayer[];
  settings: Settings;
  game: GameState | null;
  lastActive: number;
  timers: Map<string, NodeJS.Timeout>;
  turnTimerSeq: number;
  /** When the running turn timer fires (server time), sent in every view; null with no timer. */
  turnDeadlineMs: number | null;
  /** Active initial or power peeks per player, to resend after a reconnect. */
  peeks: Map<string, { refs: unknown; cards: unknown; expiresAtMs: number; initial: boolean }>;
}

export interface HubOptions {
  /** Random source, injectable for tests. */
  rng?: () => number;
  now?: () => number;
  /** Minimum peekSeconds allowed (tests may lower it). */
  log?: (msg: string) => void;
  /** When set, every socket must send an auth message with a valid session token before anything else. */
  authenticate?: (token: string) => { id: number; username: string } | null;
}

/** Sockets that do not authenticate within this time are closed. */
export const AUTH_TIMEOUT_MS = 8000;
const MAX_ROOMS_PER_USER = 3;

export class Hub {
  rooms = new Map<string, Room>();
  tokens = new Map<string, { code: string; playerId: string }>();
  conns = new Set<Conn>();
  private rng: () => number;
  private now: () => number;
  private timers: NodeJS.Timeout[] = [];

  constructor(private opts: HubOptions = {}) {
    this.rng = opts.rng ?? (() => randomInt(0, 2 ** 31) / 2 ** 31);
    this.now = opts.now ?? Date.now;
    this.timers.push(setInterval(() => this.heartbeat(), HEARTBEAT_MS).unref());
    this.timers.push(setInterval(() => this.sweep(), 10 * 60 * 1000).unref());
  }

  close() {
    this.timers.forEach(clearInterval);
    for (const r of this.rooms.values()) this.clearTimers(r);
    for (const c of this.conns) c.ws.close();
  }

  // ---------------------------------------------------------------- sockets

  attach(ws: WebSocket) {
    const conn: Conn = { ws, roomCode: null, playerId: null, lastSeen: this.now(), tokens: RATE_BURST, tokenAt: this.now(), user: null };
    this.conns.add(conn);
    ws.on('pong', () => (conn.lastSeen = this.now()));
    ws.on('message', (data, isBinary) => {
      conn.lastSeen = this.now();
      if (isBinary) return;
      // Token bucket rate limit per socket.
      const t = this.now();
      conn.tokens = Math.min(RATE_BURST, conn.tokens + ((t - conn.tokenAt) / 1000) * RATE_PER_SEC);
      conn.tokenAt = t;
      if (conn.tokens < 1) return this.sendTo(conn, { type: 'error', code: 'RATE_LIMIT', message: 'Slow down' });
      conn.tokens -= 1;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString());
      } catch {
        return this.sendTo(conn, { type: 'error', code: 'BAD_JSON', message: 'Invalid message' });
      }
      const msg = parseClientMsg(parsed);
      if (!msg) return this.sendTo(conn, { type: 'error', code: 'BAD_MESSAGE', message: 'Invalid message' });
      try {
        this.handle(conn, msg);
      } catch (err) {
        this.opts.log?.(`handler error: ${(err as Error).stack}`);
        this.sendTo(conn, { type: 'error', code: 'SERVER_ERROR', message: 'Something went wrong' });
      }
    });
    const authTimer = this.opts.authenticate
      ? setTimeout(() => {
          if (!conn.user) ws.close(4401, 'auth timeout');
        }, AUTH_TIMEOUT_MS)
      : null;
    authTimer?.unref();
    ws.on('close', () => {
      if (authTimer) clearTimeout(authTimer);
      this.detach(conn);
    });
    ws.on('error', () => this.detach(conn));
  }

  private detach(conn: Conn) {
    this.conns.delete(conn);
    const room = conn.roomCode ? this.rooms.get(conn.roomCode) : undefined;
    const p = room?.players.find((x) => x.id === conn.playerId);
    if (room && p && p.conn === conn) {
      p.conn = null;
      this.broadcastRoom(room);
    }
  }

  private heartbeat() {
    const t = this.now();
    for (const c of this.conns) {
      if (t - c.lastSeen > DEAD_AFTER_MS) {
        c.ws.terminate(); // seat is kept, the token still works
        continue;
      }
      try {
        c.ws.ping();
      } catch {
        /* ignore */
      }
    }
  }

  private sweep() {
    const t = this.now();
    for (const room of [...this.rooms.values()]) {
      if (t - room.lastActive > ROOM_IDLE_MS) this.deleteRoom(room);
    }
  }

  private sendTo(conn: Conn, msg: ServerMsg) {
    if (conn.ws.readyState === 1) conn.ws.send(JSON.stringify(msg));
  }

  private sendToPlayer(room: Room, playerId: string, msg: ServerMsg) {
    const p = room.players.find((x) => x.id === playerId);
    if (p?.conn) this.sendTo(p.conn, msg);
  }

  // ---------------------------------------------------------------- messages

  private err(conn: Conn, code: string, message: string) {
    this.sendTo(conn, { type: 'error', code, message });
  }

  private ctx(conn: Conn): { room: Room; me: RoomPlayer } | null {
    const room = conn.roomCode ? this.rooms.get(conn.roomCode) : undefined;
    const me = room?.players.find((p) => p.id === conn.playerId);
    if (!room || !me) {
      this.err(conn, 'NOT_IN_ROOM', 'You are not in a room');
      return null;
    }
    room.lastActive = this.now();
    return { room, me };
  }

  private handle(conn: Conn, msg: ClientMsg) {
    if (msg.type === 'auth') return this.authenticate(conn, msg.token);
    if (this.opts.authenticate && !conn.user && msg.type !== 'ping') {
      this.err(conn, 'UNAUTHENTICATED', 'Log in first');
      return conn.ws.close(4401, 'unauthenticated');
    }
    switch (msg.type) {
      case 'ping':
        return this.sendTo(conn, { type: 'pong' });
      case 'createRoom':
        return this.createRoom(conn, conn.user?.username ?? msg.name);
      case 'joinRoom':
        return this.joinRoom(conn, msg.code, conn.user?.username ?? msg.name);
      case 'rejoin':
        return this.rejoin(conn, msg.token);
    }
    const x = this.ctx(conn);
    if (!x) return;
    const { room, me } = x;
    const isHost = room.hostId === me.id;
    switch (msg.type) {
      case 'setSettings':
        if (!isHost) return this.err(conn, 'NOT_HOST', 'Only the host can do that');
        if (room.game) return this.err(conn, 'IN_GAME', 'Settings are locked during a game');
        room.settings = normalizeSettings(msg.settings, room.settings);
        room.settings.maxPlayers = Math.max(room.settings.maxPlayers, room.players.length);
        return this.broadcastRoom(room);
      case 'startGame':
        if (!isHost) return this.err(conn, 'NOT_HOST', 'Only the host can do that');
        if (room.game) return this.err(conn, 'IN_GAME', 'Already started');
        if (room.players.length < MIN_PLAYERS) return this.err(conn, 'TOO_FEW', 'Need at least 2 players');
        return this.startGame(room);
      case 'action':
        return this.runAction(room, me.id, msg.action, conn);
      case 'host':
        if (!isHost) return this.err(conn, 'NOT_HOST', 'Only the host can do that');
        return this.hostCmd(room, msg.cmd, conn);
      case 'kick':
        if (!isHost) return this.err(conn, 'NOT_HOST', 'Only the host can do that');
        if (room.game) return this.err(conn, 'IN_GAME', 'Cannot remove players during a game');
        if (msg.playerId === me.id) return;
        return this.removePlayer(room, msg.playerId, 'KICKED');
      case 'leave':
        return this.leave(room, me, conn);
    }
  }

  private authenticate(conn: Conn, token: string) {
    if (!this.opts.authenticate) return this.sendTo(conn, { type: 'authed', username: '' });
    const user = this.opts.authenticate(token);
    if (!user) {
      this.err(conn, 'UNAUTHENTICATED', 'Session expired, log in again');
      return conn.ws.close(4401, 'bad token');
    }
    conn.user = user;
    this.sendTo(conn, { type: 'authed', username: user.username });
  }

  private newCode(): string {
    for (let i = 0; i < 200; i++) {
      let code = '';
      for (let k = 0; k < ROOM_CODE_LENGTH; k++) code += ROOM_CODE_LETTERS[Math.floor(this.rng() * ROOM_CODE_LETTERS.length)];
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('no free room code');
  }

  private newToken() {
    return randomBytes(24).toString('hex');
  }

  private addPlayer(room: Room, name: string, conn: Conn): RoomPlayer {
    let unique = name;
    for (let i = 2; room.players.some((p) => p.name.toLowerCase() === unique.toLowerCase()); i++) unique = `${name.slice(0, 13)} ${i}`;
    const p: RoomPlayer = { id: randomBytes(6).toString('hex'), name: unique, token: this.newToken(), conn, userId: conn.user?.id };
    room.players.push(p);
    this.tokens.set(p.token, { code: room.code, playerId: p.id });
    this.bind(conn, room, p);
    return p;
  }

  private bind(conn: Conn, room: Room, p: RoomPlayer) {
    if (p.conn && p.conn !== conn) {
      const old = p.conn;
      p.conn = null;
      old.roomCode = null;
      old.playerId = null;
      old.ws.close(4000, 'replaced');
    }
    p.conn = conn;
    conn.roomCode = room.code;
    conn.playerId = p.id;
  }

  private createRoom(conn: Conn, name: string) {
    this.unbind(conn);
    if (this.rooms.size > 5000) return this.err(conn, 'BUSY', 'Server is full');
    if (conn.user) {
      const uid = conn.user.id;
      const hosted = [...this.rooms.values()].filter((r) => r.players.find((p) => p.id === r.hostId)?.userId === uid).length;
      if (hosted >= MAX_ROOMS_PER_USER) return this.err(conn, 'TOO_MANY_ROOMS', 'Too many rooms');
    }
    const code = this.newCode();
    const room: Room = {
      code,
      hostId: '',
      players: [],
      settings: { ...DEFAULT_SETTINGS },
      game: null,
      lastActive: this.now(),
      timers: new Map(),
      turnTimerSeq: -1,
      turnDeadlineMs: null,
      peeks: new Map(),
    };
    this.rooms.set(code, room);
    const p = this.addPlayer(room, name, conn);
    room.hostId = p.id;
    this.sendTo(conn, { type: 'hello', token: p.token, playerId: p.id });
    this.broadcastRoom(room);
  }

  private joinRoom(conn: Conn, code: string, name: string) {
    const room = this.rooms.get(code);
    if (!room) return this.err(conn, 'ROOM_NOT_FOUND', 'Room not found');
    // The same account re-entering a room takes over its own seat instead of adding a second one.
    const own = conn.user && room.players.find((p) => p.userId === conn.user!.id);
    if (own) {
      if (conn.roomCode !== room.code) this.unbind(conn);
      return this.rejoin(conn, own.token);
    }
    if (room.game) return this.err(conn, 'GAME_STARTED', 'The game already started');
    if (room.players.length >= room.settings.maxPlayers) return this.err(conn, 'ROOM_FULL', 'Room is full');
    this.unbind(conn);
    room.lastActive = this.now();
    const p = this.addPlayer(room, name, conn);
    this.sendTo(conn, { type: 'hello', token: p.token, playerId: p.id });
    this.broadcastRoom(room);
  }

  private rejoin(conn: Conn, token: string) {
    const ref = this.tokens.get(token);
    const room = ref && this.rooms.get(ref.code);
    const p = room?.players.find((x) => x.id === ref?.playerId);
    if (!room || !p || (conn.user && p.userId !== conn.user.id)) return this.err(conn, 'BAD_TOKEN', 'Session expired');
    room.lastActive = this.now();
    this.bind(conn, room, p);
    this.sendTo(conn, { type: 'hello', token: p.token, playerId: p.id });
    this.sendRoom(room, conn);
    if (room.game) {
      this.sendTo(conn, { type: 'view', view: this.viewOf(room, p.id, this.now()) });
      const pk = room.peeks.get(p.id);
      if (pk && pk.expiresAtMs > this.now()) {
        this.sendTo(conn, { type: 'peek', refs: pk.refs as never, cards: pk.cards as never, durationMs: pk.expiresAtMs - this.now(), initial: pk.initial });
      }
    }
    this.broadcastRoom(room);
  }

  private unbind(conn: Conn) {
    const room = conn.roomCode ? this.rooms.get(conn.roomCode) : undefined;
    const p = room?.players.find((x) => x.id === conn.playerId);
    if (room && p && p.conn === conn) {
      p.conn = null;
      if (!room.game) this.removePlayer(room, p.id, null);
    }
    conn.roomCode = null;
    conn.playerId = null;
  }

  private leave(room: Room, me: RoomPlayer, conn: Conn) {
    if (!room.game) {
      this.removePlayer(room, me.id, null);
    } else {
      // Seat is kept (the host can skip turns), but this device forgets the session.
      me.conn = null;
      this.tokens.delete(me.token);
      this.broadcastRoom(room);
    }
    conn.roomCode = null;
    conn.playerId = null;
  }

  private removePlayer(room: Room, playerId: string, notify: string | null) {
    const p = room.players.find((x) => x.id === playerId);
    if (!p) return;
    room.players = room.players.filter((x) => x !== p);
    this.tokens.delete(p.token);
    if (p.conn) {
      if (notify) this.sendTo(p.conn, { type: 'error', code: notify, message: 'You were removed from the room' });
      p.conn.roomCode = null;
      p.conn.playerId = null;
    }
    if (room.players.length === 0) return this.deleteRoom(room);
    if (room.hostId === playerId) room.hostId = (room.players.find((x) => x.conn) ?? room.players[0]!).id;
    this.broadcastRoom(room);
  }

  private deleteRoom(room: Room) {
    this.clearTimers(room);
    for (const p of room.players) {
      this.tokens.delete(p.token);
      if (p.conn) {
        p.conn.roomCode = null;
        p.conn.playerId = null;
      }
    }
    this.rooms.delete(room.code);
  }

  // ---------------------------------------------------------------- game

  private startGame(room: Room) {
    this.clearTimers(room);
    room.peeks.clear();
    const ids = room.players.map((p) => p.id);
    room.game = createGame(room.settings, ids, this.rng);
    room.turnTimerSeq = -1;
    this.broadcastRoom(room);
    this.afterChange(room, []);
  }

  private hostCmd(room: Room, cmd: string, conn: Conn) {
    const g = room.game;
    if (!g) return this.err(conn, 'NO_GAME', 'No game running');
    switch (cmd) {
      case 'skipTurn':
        return this.runServerAction(room, { type: 'skipTurn' }, conn);
      case 'forceNext':
        return this.runServerAction(room, { type: 'forceNextRound' }, conn);
      case 'endGame':
        return this.runServerAction(room, { type: 'endGame' }, conn);
      case 'playAgain':
        if (g.phase !== 'GAME_END') return this.err(conn, 'BAD_PHASE', 'The game is not over');
        return this.startGame(room);
      case 'lobby':
        if (g.phase !== 'GAME_END') return this.err(conn, 'BAD_PHASE', 'The game is not over');
        this.clearTimers(room);
        room.game = null;
        room.peeks.clear();
        return this.broadcastRoom(room);
    }
  }

  private runServerAction(room: Room, action: Action, conn?: Conn) {
    this.runAction(room, '', action, conn, true);
  }

  private runAction(room: Room, playerId: string, action: Action, conn?: Conn, server = false) {
    const game = room.game;
    if (!game) return conn && this.err(conn, 'NO_GAME', 'No game running');
    const res = applyAction(game, playerId, action, this.now(), this.rng);
    if (res.error) {
      // A jump that lost the race stays silent in the engine, but the jumper is told ("Too slow").
      const tellJumper = res.error.code === 'STALE' && action.type === 'jump';
      if (conn && (!res.error.silent || tellJumper) && !server) this.err(conn, res.error.code, res.error.message);
      else if (conn && server) this.err(conn, res.error.code, res.error.message);
      return;
    }
    room.game = res.state;
    room.lastActive = this.now();
    this.afterChange(room, res.events);
  }

  private afterChange(room: Room, events: GameEvent[]) {
    const game = room.game!;
    for (const ev of events) {
      if (ev.type === 'peek') {
        room.peeks.set(ev.to, { refs: ev.refs, cards: ev.cards, expiresAtMs: ev.expiresAtMs, initial: ev.initial });
        this.sendToPlayer(room, ev.to, { type: 'peek', refs: ev.refs, cards: ev.cards, durationMs: ev.durationMs, initial: ev.initial });
      } else if (ev.type !== 'log') {
        this.broadcast(room, { type: 'event', event: ev });
      }
    }
    // Timers first: they set the turn deadline that the views carry.
    this.syncTimers(room, game);
    this.broadcastViews(room);
  }

  private broadcastViews(room: Room) {
    const g = room.game;
    if (!g) return;
    const t = this.now();
    for (const p of room.players) if (p.conn) this.sendTo(p.conn, { type: 'view', view: this.viewOf(room, p.id, t) });
  }

  /** The engine's view plus what only the server knows: the turn deadline. */
  private viewOf(room: Room, playerId: string, now: number) {
    return { ...viewFor(room.game!, playerId, now), turnDeadlineMs: room.turnDeadlineMs };
  }

  // ---------------------------------------------------------------- timers

  private setTimer(room: Room, key: string, ms: number, fn: () => void) {
    const old = room.timers.get(key);
    if (old) clearTimeout(old);
    const t = setTimeout(() => {
      room.timers.delete(key);
      try {
        fn();
      } catch (e) {
        this.opts.log?.(`timer error ${key}: ${(e as Error).stack}`);
      }
    }, Math.max(0, ms));
    t.unref?.();
    room.timers.set(key, t);
  }

  private clearTimer(room: Room, key: string) {
    const t = room.timers.get(key);
    if (t) clearTimeout(t);
    room.timers.delete(key);
  }

  private clearTimers(room: Room) {
    for (const t of room.timers.values()) clearTimeout(t);
    room.timers.clear();
    room.turnTimerSeq = -1;
    room.turnDeadlineMs = null;
  }

  private syncTimers(room: Room, g: GameState) {
    const now = this.now();

    // Initial peek: start play once everyone has chosen and the longest peek is over.
    if (g.phase === 'INITIAL_PEEK') {
      if (g.players.every((p) => p.peek)) {
        const at = Math.max(...g.players.map((p) => p.peek!.atMs)) + g.settings.peekSeconds * 1000;
        this.setTimer(room, 'peekTick', at - now + 30, () => this.runServerAction(room, { type: 'tick' }));
      }
      if (!room.timers.has('autoPeek')) {
        this.setTimer(room, 'autoPeek', AUTO_PEEK_AFTER_MS, () => this.autoPeek(room));
      }
    } else {
      this.clearTimer(room, 'peekTick');
      this.clearTimer(room, 'autoPeek');
    }

    // Gives: after the deadline the server picks a random card for the jumper.
    const live = new Set(g.pendingGives.map((x) => `give:${x.id}`));
    for (const key of [...room.timers.keys()]) if (key.startsWith('give:') && !live.has(key)) this.clearTimer(room, key);
    for (const give of g.pendingGives) {
      const key = `give:${give.id}`;
      if (room.timers.has(key)) continue;
      this.setTimer(room, key, give.deadlineMs - now + 20, () => {
        const cur = room.game;
        const still = cur?.pendingGives.find((x) => x.id === give.id);
        if (!cur || !still) return;
        const giver = cur.players.find((p) => p.id === still.giver)!;
        const occ = giver.slots.map((s, i) => (s.card ? i : -1)).filter((i) => i >= 0);
        if (!occ.length) return;
        this.runAction(room, still.giver, { type: 'giveCard', slot: occ[Math.floor(this.rng() * occ.length)]! });
      });
    }

    // Reveals: refresh snapshots when the reveal ends so the card is dropped from clients.
    // Expired reveals stay in the state until the next action, so only future ones get a timer.
    const reveals = g.reveals.filter((r) => r.untilMs > now);
    if (reveals.length) {
      const next = Math.min(...reveals.map((r) => r.untilMs));
      this.setTimer(room, 'reveal', next - now + 30, () => {
        if (room.game) this.syncTimers(room, room.game);
        this.broadcastViews(room);
      });
    } else this.clearTimer(room, 'reveal');

    // Last chance to jump in after the final turn. A pending give holds it open.
    if (g.phase === 'LAST_CALL' && !g.pendingGives.length) {
      this.setTimer(room, 'lastCall', g.lastCallUntilMs! - now + 20, () => this.runServerAction(room, { type: 'tick' }));
    } else this.clearTimer(room, 'lastCall');

    // Optional per turn timer.
    const secs = g.settings.turnTimeoutSeconds;
    const playing = g.phase === 'AWAIT_ACTION' || g.phase === 'FINAL_TURNS' || g.phase === 'HOLDING_DRAWN' || g.phase === 'POWER_PENDING';
    if (secs && playing) {
      if (room.turnTimerSeq !== g.turnSeq) {
        room.turnTimerSeq = g.turnSeq;
        room.turnDeadlineMs = now + secs * 1000;
        const seq = g.turnSeq;
        this.setTimer(room, 'turn', secs * 1000, () => {
          if (room.game && room.game.turnSeq === seq) this.runServerAction(room, { type: 'skipTurn', timedOut: true });
        });
      }
    } else {
      this.clearTimer(room, 'turn');
      room.turnTimerSeq = -1;
      room.turnDeadlineMs = null;
    }
  }

  private autoPeek(room: Room) {
    const g = room.game;
    if (!g || g.phase !== 'INITIAL_PEEK') return;
    for (const p of g.players) {
      const cur = room.game!;
      const ps = cur.players.find((x) => x.id === p.id)!;
      if (ps.peek) continue;
      const slots = ps.slots.map((_, i) => i);
      const a = slots.splice(Math.floor(this.rng() * slots.length), 1)[0]!;
      const b = slots[Math.floor(this.rng() * slots.length)]!;
      this.runAction(room, p.id, { type: 'peekInitial', slots: [a, b] });
    }
  }

  // ---------------------------------------------------------------- room messages

  private roomInfo(room: Room): ServerMsg {
    const players: RoomPlayerInfo[] = room.players.map((p) => ({ id: p.id, name: p.name, connected: !!p.conn }));
    return { type: 'room', code: room.code, players, settings: room.settings, hostId: room.hostId, started: !!room.game };
  }

  private sendRoom(room: Room, conn: Conn) {
    this.sendTo(conn, this.roomInfo(room));
  }

  private broadcastRoom(room: Room) {
    this.broadcast(room, this.roomInfo(room));
  }

  private broadcast(room: Room, msg: ServerMsg) {
    for (const p of room.players) if (p.conn) this.sendTo(p.conn, msg);
  }
}
