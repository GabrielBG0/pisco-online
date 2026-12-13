import { useSyncExternalStore } from 'react';
import type { Card, PlayerView, Settings, SlotRef } from '@shared/types';
import type { ClientMsg, HostCmd, RoomPlayerInfo, ServerMsg } from '@shared/protocol';
import { DEFAULT_SETTINGS } from '@shared/constants';
import { detectLang, translate, type Lang } from './i18n';
import { feedback } from './feedback';

export interface PeekState {
  refs: SlotRef[];
  cards: Card[];
  startedAt: number;
  durationMs: number;
  initial: boolean;
}
export interface Flash {
  ref: SlotRef;
  ok: boolean;
  until: number;
}
export interface Store {
  status: 'connecting' | 'open' | 'reconnecting';
  everOpen: boolean;
  playerId: string;
  code: string;
  hostId: string;
  players: RoomPlayerInfo[];
  settings: Settings;
  started: boolean;
  view: PlayerView | null;
  /** serverNow minus local now, measured when the last view arrived. */
  offsetMs: number;
  peek: PeekState | null;
  flash: Flash | null;
  toast: string | null;
  lang: Lang;
  sound: boolean;
  /** null until /api/config answers; false when the server runs without login. */
  authRequired: boolean | null;
  signup: 'invite' | 'open' | 'closed';
  /** Logged in account, or null. */
  user: { username: string; token: string; isAdmin: boolean } | null;
  authBusy: boolean;
}

const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

const blankRoom = { playerId: '', code: '', hostId: '', players: [], started: false, view: null, peek: null, flash: null } as const;

let state: Store = {
  status: 'connecting',
  everOpen: false,
  ...blankRoom,
  players: [],
  settings: DEFAULT_SETTINGS,
  offsetMs: 0,
  toast: null,
  lang: detectLang(),
  sound: lsGet('pisco.sound') === '1',
  authRequired: null,
  signup: 'invite',
  user: null,
  authBusy: false,
};
const listeners = new Set<() => void>();
export const getState = () => state;
function set(patch: Partial<Store>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function useStore<T>(sel: (s: Store) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sel(state),
  );
}

export const serverNow = () => Date.now() + state.offsetMs;

export function setLang(lang: Lang) {
  lsSet('pisco.lang', lang);
  document.documentElement.lang = lang;
  set({ lang });
}
export function setSound(on: boolean) {
  lsSet('pisco.sound', on ? '1' : '0');
  set({ sound: on });
}
export const savedName = () => lsGet('pisco.name') ?? '';

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(code: string) {
  const key = `err.${code}`;
  const msg = translate(state.lang, key) === key ? translate(state.lang, 'err.generic') : translate(state.lang, key);
  set({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => set({ toast: null }), 3000);
}

// ------------------------------------------------------------------ socket

let ws: WebSocket | null = null;
let backoff = 500;
let pending: ClientMsg | null = null;
let lastMsgAt = Date.now();
let started = false;

/** Server origin. Empty means same origin (served by the Pisco server itself); set VITE_SERVER_URL when the client is hosted elsewhere. */
const SERVER = ((import.meta.env.VITE_SERVER_URL as string | undefined) ?? '').replace(/\/$/, '');

function url() {
  if (SERVER) return `${SERVER.replace(/^http/, 'ws')}/ws`;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

// ------------------------------------------------------------------ accounts

async function api(path: string, init?: { body?: unknown; token?: string }): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(SERVER + path, {
      method: init?.body ? 'POST' : 'GET',
      headers: {
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
        ...(init?.token ? { authorization: `Bearer ${init.token}` } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { status: 0, data: { error: 'NETWORK' } };
  }
}

function saveSession(user: Store['user']) {
  lsSet('pisco.session', user ? JSON.stringify(user) : null);
  set({ user });
}

function loadSession(): Store['user'] {
  try {
    const v = JSON.parse(lsGet('pisco.session') ?? 'null') as { username?: unknown; token?: unknown } | null;
    // isAdmin only controls what the UI shows; it is refreshed from /api/me and the server enforces it.
    return v && typeof v.username === 'string' && typeof v.token === 'string' ? { username: v.username, token: v.token, isAdmin: false } : null;
  } catch {
    return null;
  }
}

/** Logs in or registers. Returns an error code, or null on success. */
export async function authenticate(mode: 'login' | 'register', username: string, password: string, invite: string): Promise<string | null> {
  set({ authBusy: true });
  const { status, data } = await api(`/api/${mode}`, { body: { username, password, invite } });
  set({ authBusy: false });
  if (status === 200 || status === 201) {
    saveSession({ username: String(data.username), token: String(data.token), isAdmin: data.isAdmin === true });
    open();
    return null;
  }
  return typeof data.error === 'string' ? data.error : 'generic';
}

/** Admin only: asks the server for a new single use invite code. */
export async function createInvite(): Promise<{ invite?: string; error?: string }> {
  const { status, data } = await api('/api/admin/invites', { body: {}, token: state.user?.token });
  if (status === 201) return { invite: String(data.invite) };
  return { error: typeof data.error === 'string' ? data.error : 'generic' };
}

export interface InviteInfo {
  id: number;
  hint: string;
  /** Full code, only while the invite is available (null for older invites). */
  code: string | null;
  createdAt: number;
  status: 'available' | 'used' | 'revoked';
  usedBy: string | null;
  usedAt: number | null;
}

const errorOf = (data: Record<string, unknown>) => (typeof data.error === 'string' ? data.error : 'generic');

export async function listInvites(): Promise<{ invites?: InviteInfo[]; error?: string }> {
  const { status, data } = await api('/api/admin/invites', { token: state.user?.token });
  return status === 200 && Array.isArray(data.invites) ? { invites: data.invites as InviteInfo[] } : { error: errorOf(data) };
}

/** Returns an error code, or null on success. */
export async function revokeInvite(id: number): Promise<string | null> {
  const { status, data } = await api('/api/admin/invites/revoke', { body: { id }, token: state.user?.token });
  return status === 200 ? null : errorOf(data);
}

export async function logout() {
  const token = state.user?.token;
  if (token) void api('/api/logout', { body: {}, token });
  saveSession(null);
  resetRoom();
  const sock = ws;
  ws = null;
  sock?.close();
  set({ status: 'connecting', everOpen: false });
}

function resetRoom() {
  lsSet('pisco.token', null);
  set({ ...blankRoom, players: [] });
}

export async function connect() {
  if (started) return;
  started = true;
  const cfg = await api('/api/config');
  const authRequired = cfg.data.authRequired === true;
  set({ authRequired, signup: (cfg.data.signup as Store['signup']) ?? 'invite' });
  if (authRequired) {
    const saved = loadSession();
    if (saved) {
      const me = await api('/api/me', { token: saved.token });
      if (me.status === 200) set({ user: { ...saved, isAdmin: me.data.isAdmin === true } });
      else if (me.status === 401) saveSession(null);
      else set({ user: saved }); // server unreachable: keep the session, the socket will retry
    }
  }
  if (!authRequired || state.user) open();
  setInterval(() => {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ping' }));
      if (Date.now() - lastMsgAt > 40000) ws.close(); // dead socket: reconnect
    }
  }, 15000);
  // Come back quickly when the phone wakes up.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (!ws || ws.readyState > 1)) open();
  });
  window.addEventListener('online', () => {
    if (!ws || ws.readyState > 1) open();
  });
}

/** Set once the server accepted our session on this socket; game messages wait for it. */
let socketReady = false;

function onReady(sock: WebSocket) {
  socketReady = true;
  set({ status: 'open', everOpen: true });
  const token = lsGet('pisco.token');
  if (pending) {
    sock.send(JSON.stringify(pending));
    pending = null;
  } else if (token) {
    sock.send(JSON.stringify({ type: 'rejoin', token }));
  }
}

function open() {
  if (state.authRequired && !state.user) return;
  if (ws && ws.readyState <= 1) return;
  set({ status: state.everOpen ? 'reconnecting' : 'connecting' });
  const sock = new WebSocket(url());
  ws = sock;
  socketReady = false;
  sock.onopen = () => {
    backoff = 500;
    lastMsgAt = Date.now();
    if (state.authRequired && state.user) sock.send(JSON.stringify({ type: 'auth', token: state.user.token }));
    else onReady(sock);
  };
  sock.onmessage = (e) => {
    lastMsgAt = Date.now();
    let m: ServerMsg;
    try {
      m = JSON.parse(e.data) as ServerMsg;
    } catch {
      return;
    }
    onMessage(m);
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    if (state.authRequired && !state.user) return; // logged out, nothing to reconnect
    set({ status: 'reconnecting' });
    const wait = backoff;
    backoff = Math.min(5000, backoff * 2);
    setTimeout(open, wait);
  };
  sock.onerror = () => sock.close();
}

let peekTimer: ReturnType<typeof setTimeout> | undefined;

function onMessage(m: ServerMsg) {
  switch (m.type) {
    case 'authed':
      if (ws) onReady(ws);
      break;
    case 'hello':
      lsSet('pisco.token', m.token);
      set({ playerId: m.playerId });
      break;
    case 'room':
      set({ code: m.code, hostId: m.hostId, players: m.players, settings: m.settings, started: m.started, view: m.started ? state.view : null });
      break;
    case 'view': {
      const prev = state.view;
      set({ view: m.view, offsetMs: m.view.serverNowMs - Date.now() });
      if (prev && prev.round !== m.view.round) set({ peek: null });
      break;
    }
    case 'peek':
      clearTimeout(peekTimer);
      set({ peek: { refs: m.refs, cards: m.cards, startedAt: Date.now(), durationMs: m.durationMs, initial: m.initial } });
      // One shot: the card data is dropped as soon as the countdown ends.
      peekTimer = setTimeout(() => set({ peek: null }), m.durationMs);
      break;
    case 'event':
      if (m.event.type === 'turn' && m.event.playerId === state.playerId) feedback('turn');
      if (m.event.type === 'jumpResult') {
        set({ flash: { ref: m.event.target, ok: m.event.ok, until: Date.now() + 900 } });
        if (m.event.actor === state.playerId) feedback(m.event.ok ? 'jumpOk' : 'jumpBad');
        else feedback(m.event.ok ? 'tick' : 'tick');
      }
      break;
    case 'error':
      if (m.code === 'UNAUTHENTICATED') {
        saveSession(null);
        resetRoom();
        toast(m.code);
        break;
      }
      if (m.code === 'BAD_TOKEN' || m.code === 'KICKED' || m.code === 'NOT_IN_ROOM') {
        resetRoom();
        if (m.code === 'KICKED') toast(m.code);
        break;
      }
      toast(m.code);
      break;
    case 'pong':
      break;
  }
}

function send(m: ClientMsg) {
  if (ws?.readyState === WebSocket.OPEN && socketReady) ws.send(JSON.stringify(m));
}

export function createRoom(name: string) {
  lsSet('pisco.name', name);
  const m: ClientMsg = { type: 'createRoom', name };
  if (ws?.readyState === WebSocket.OPEN && socketReady) send(m);
  else pending = m;
}
export function joinRoom(code: string, name: string) {
  lsSet('pisco.name', name);
  const m: ClientMsg = { type: 'joinRoom', code, name };
  if (ws?.readyState === WebSocket.OPEN && socketReady) send(m);
  else pending = m;
}
export const sendAction = (action: Extract<ClientMsg, { type: 'action' }>['action']) => send({ type: 'action', action });
export const hostCmd = (cmd: HostCmd) => send({ type: 'host', cmd });
export const setSettings = (settings: Partial<Settings>) => send({ type: 'setSettings', settings });
export const startGame = () => send({ type: 'startGame' });
export const kick = (playerId: string) => send({ type: 'kick', playerId });
export function leaveRoom() {
  send({ type: 'leave' });
  resetRoom();
  history.replaceState(null, '', '/');
}
