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

function url() {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

function resetRoom() {
  lsSet('pisco.token', null);
  set({ ...blankRoom, players: [] });
}

export function connect() {
  if (started) return;
  started = true;
  open();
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

function open() {
  if (ws && ws.readyState <= 1) return;
  set({ status: state.everOpen ? 'reconnecting' : 'connecting' });
  const sock = new WebSocket(url());
  ws = sock;
  sock.onopen = () => {
    backoff = 500;
    lastMsgAt = Date.now();
    set({ status: 'open', everOpen: true });
    const token = lsGet('pisco.token');
    if (pending) {
      sock.send(JSON.stringify(pending));
      pending = null;
    } else if (token) {
      sock.send(JSON.stringify({ type: 'rejoin', token }));
    }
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
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}

export function createRoom(name: string) {
  lsSet('pisco.name', name);
  const m: ClientMsg = { type: 'createRoom', name };
  if (ws?.readyState === WebSocket.OPEN) send(m);
  else pending = m;
}
export function joinRoom(code: string, name: string) {
  lsSet('pisco.name', name);
  const m: ClientMsg = { type: 'joinRoom', code, name };
  if (ws?.readyState === WebSocket.OPEN) send(m);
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
