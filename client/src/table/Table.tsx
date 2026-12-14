import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Card, PlayerView, SlotRef } from '@shared/types';
import { cardPoints } from '@shared/cards';
import { WRONG_JUMP_REVEAL_MS } from '@shared/constants';
import { CardView, cardLabel, cardName } from '../components/Card';
import { Dialog } from '../components/Overlay';
import { Toast } from '../components/Toast';
import { hostCmd, leaveRoom, sendAction, serverNow, useStore } from '../store';
import { useT } from '../useT';
import { tableLayout } from './layout';
import { canJump, canStop, countdown, doneAfterStop, finalTurnsLeft, modeOf, nextPlayer, othersInOrder, same, seatTag, togglePick } from './model';
import { Seat, type SeatTagView } from './Seat';
import { Piles } from './Piles';
import { Hand } from './Hand';
import { ActionBar, type BarButton } from './ActionBar';
import { TableHeader } from './TableHeader';
import { OfflineIcon } from '../components/Icons';
import { HelpSheet, LanguageSheet, MenuSheet, ScoresSheet } from './Sheets';
import { FinalStandings } from './FinalStandings';
import { slotKey } from './derive';

const JUMP_ARM_MS = 4000;

export type SlotRender = (pid: string, i: number, w: number, h: number, style: CSSProperties) => ReactNode;

/** Re-renders every `ms` while `active`. */
function useTicker(active: boolean, ms = 100) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [active, ms]);
}

/** Size of an element's content box, in CSS pixels. */
function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 390, h: 844, left: 0, top: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      // Safe area insets are padding: the stage is placed from the padding edge, so it moves by them.
      const left = parseFloat(cs.paddingLeft);
      const top = parseFloat(cs.paddingTop);
      setSize((o) => (o.w === w && o.h === h && o.left === left && o.top === top ? o : { w, h, left, top }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Turn deadline from the server, when it sends one (older servers do not). */
/** Older servers send no turnDeadlineMs: then there is no countdown. */
const turnDeadline = (v: PlayerView): number | null => v.turnDeadlineMs ?? null;

type SheetKind = 'menu' | 'scores' | 'lang' | 'help' | null;
type DialogKind = 'end' | 'leave' | 'stop' | null;

export function Table() {
  const t = useT();
  const s = useStore((x) => x);
  const view = s.view!;
  const lang = s.lang;
  const me = view.players.find((p) => p.id === view.you)!;
  const nameOf = (id: string) => (id === view.you ? t('you.label') : s.players.find((p) => p.id === id)?.name ?? '?');
  const isHost = s.hostId === s.playerId;

  const [sel, setSel] = useState<SlotRef[]>([]);
  const [takeMode, setTakeMode] = useState(false);
  const [armedUntil, setArmedUntil] = useState(0);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [holdP, setHoldP] = useState<number | null>(null);
  const [showHands, setShowHands] = useState(false);

  const now = Date.now();
  const sNow = serverNow();
  const mode = modeOf(view, takeMode);
  const armed = armedUntil > now && canJump(view);
  const peek = s.peek && s.peek.startedAt + s.peek.durationMs > now ? s.peek : null;
  const myWrong = s.flash && s.flash.until > now && !s.flash.ok && s.flash.actor === view.you ? s.flash : null;
  const flashLive = !!s.flash && s.flash.until > now;
  const changedLive = Object.values(s.changed).some((c) => c.until > now);
  const giveMine = view.pendingGives.find((g) => g.giver === view.you);
  const giveToMe = view.pendingGives.find((g) => g.receiver === view.you);
  const tdl = turnDeadline(view);
  useTicker(!!peek || armed || view.phase === 'LAST_CALL' || flashLive || changedLive || view.reveals.length > 0 || view.pendingGives.length > 0 || holdP !== null || tdl !== null);

  // Reset local picks when the situation changes.
  const resetKey = `${view.phase}|${view.activeId}|${view.round}|${view.power?.stage ?? ''}|${giveMine?.id ?? ''}`;
  useEffect(() => {
    setSel([]);
    setTakeMode(false);
  }, [resetKey]);
  useEffect(() => {
    if (view.phase !== 'GAME_END') setShowHands(false);
  }, [view.phase]);
  const armTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(armTimer.current), []);
  const disarm = () => {
    clearTimeout(armTimer.current);
    setArmedUntil(0);
  };
  const toggleJump = () => {
    if (armed) return disarm();
    clearTimeout(armTimer.current);
    setArmedUntil(Date.now() + JUMP_ARM_MS);
    armTimer.current = setTimeout(() => setArmedUntil(0), JUMP_ARM_MS);
  };

  // ---------------------------------------------------------------- layout
  const others = useMemo(() => othersInOrder(view), [view]);
  const [wrapRef, box] = useBoxSize<HTMLDivElement>();
  const L = tableLayout({ vw: box.w, vh: box.h, opponents: others.map((p) => p.slots.length), hand: me.slots.length, armed });

  // ---------------------------------------------------------------- taps
  const slotOf = (r: SlotRef) => view.players.find((p) => p.id === r.playerId)?.slots[r.slot];
  const lookNeed = view.power?.kind === 'K' ? 2 : 1;
  const tappable = (ref: SlotRef): boolean => {
    const sv = slotOf(ref);
    if (!sv || sv.state === 'empty') return false;
    const own = ref.playerId === view.you;
    if (armed) return sv.state === 'down';
    switch (mode) {
      case 'peekPick':
        return own && sv.state === 'down';
      case 'give':
      case 'take':
      case 'holding':
        return own;
      case 'look':
        return sv.state === 'down';
      case 'pswap':
        return true;
      default:
        return false;
    }
  };
  const onSlotTap = (ref: SlotRef) => {
    if (!tappable(ref)) return;
    const sv = slotOf(ref)!;
    if (armed) {
      sendAction({ type: 'jump', target: ref, expectedVersion: sv.version });
      disarm();
      return;
    }
    switch (mode) {
      case 'peekPick':
        return setSel((c) => togglePick(c, ref, 2));
      case 'give':
      case 'take':
      case 'holding':
        return setSel((c) => (c.some((r) => same(r, ref)) ? [] : [ref]));
      case 'look':
        return setSel((c) => togglePick(c, ref, lookNeed));
      case 'pswap':
        return setSel((c) => togglePick(c, ref, 2));
    }
  };

  // ---------------------------------------------------------------- card rendering
  const powerLooked = view.power?.looked ?? [];
  const initialPeekFace = (ref: SlotRef): Card | null => {
    if (!peek || !peek.initial) return null;
    const i = peek.refs.findIndex((r) => same(r, ref));
    return i >= 0 ? peek.cards[i]! : null;
  };
  const peekBar = peek ? countdown(peek.startedAt + peek.durationMs, peek.durationMs, now).frac : null;
  const slot: SlotRender = (pid, i, w, h, style) => {
    const p = view.players.find((x) => x.id === pid)!;
    const sv = p.slots[i]!;
    const ref = { playerId: pid, slot: i };
    const own = pid === view.you;
    const nm = nameOf(pid);
    const reveal = view.reveals.find((r) => same(r.ref, ref));
    const flash = s.flash && flashLive && same(s.flash.ref, ref) ? (s.flash.ok ? 'ok' : 'bad') : null;
    if (sv.state === 'empty') {
      const reserved = view.pendingGives.some((g) => g.receiver === pid && g.slot === i);
      return (
        <CardView
          key={i}
          w={w}
          h={h}
          card={null}
          empty
          emptyText={reserved ? '?' : undefined}
          label={t('aria.empty', { name: nm, n: i + 1 })}
          style={style}
          className={flash === 'ok' ? 'jump-ok' : ''}
        />
      );
    }
    const pf = initialPeekFace(ref);
    const face = pf ?? (sv.state === 'up' ? sv.card ?? null : null);
    const label = face
      ? own
        ? t('aria.yourSlotFace', { n: i + 1, card: cardName(lang, face) })
        : t('aria.slotFace', { name: nm, n: i + 1, card: cardName(lang, face) })
      : own
        ? t('aria.yourSlot', { n: i + 1 })
        : t('aria.slot', { name: nm, n: i + 1 });
    const canTap = tappable(ref);
    const ch = s.changed[slotKey(pid, i)];
    const bar = pf ? peekBar : reveal ? countdown(reveal.untilMs, WRONG_JUMP_REVEAL_MS, sNow).frac : null;
    return (
      <CardView
        key={i}
        w={w}
        h={h}
        card={face}
        label={label}
        style={style}
        onClick={canTap ? () => onSlotTap(ref) : undefined}
        target={canTap && !sel.some((r) => same(r, ref))}
        selected={sel.some((r) => same(r, ref))}
        changed={!!ch && ch.until > now}
        peeked={powerLooked.some((r) => same(r, ref)) || (!!peek && !peek.initial && peek.refs.some((r) => same(r, ref)))}
        jump={flash ?? (reveal ? 'bad' : null)}
        bar={bar}
      />
    );
  };

  // ---------------------------------------------------------------- seats
  const next = nextPlayer(view);
  const done = doneAfterStop(view);
  const lr = view.lastRound;
  const showdown = view.phase === 'ROUND_END' || view.phase === 'GAME_END';
  const maxAdd = lr ? Math.max(...Object.values(lr.totals)) : 0;
  const threshold = view.settings.loseThreshold;
  const pointsTag = (pid: string): SeatTagView | null => {
    if (!lr || !showdown) return null;
    const n = lr.totals[pid] ?? 0;
    if (lr.newlyLost.includes(pid)) return { kind: 'pointsBad', text: t('tag.pointsOut', { n }) };
    if (lr.stopCaller === pid) return { kind: 'pointsStop', text: t('tag.pointsStop', { n }) };
    if (n === maxAdd && !lr.winners.includes(pid) && n > 0) return { kind: 'pointsBad', text: t('tag.points', { n }) };
    return { kind: 'points', text: t('tag.points', { n }) };
  };
  const seatTagOf = (pid: string): SeatTagView | null => {
    if (showdown) return pointsTag(pid);
    const swapped = Object.entries(s.changed).some(([k, c]) => k.startsWith(`${pid}:`) && c.swap && c.until > now);
    const connected = s.players.find((x) => x.id === pid)?.connected ?? true;
    const tg = seatTag(view, pid, { connected, swapped, next, done });
    if (!tg) return null;
    const key = { next: 'tag.next', swapped: 'tag.swapped', ready: 'tag.ready', picking: 'tag.picking', offline: 'tag.offline', done: 'tag.done', stop: 'tag.stop', lost: tg.n ? 'tag.lostIn' : 'tag.lost', noCards: 'tag.noCards', getsCard: 'tag.getsCard', pickingCard: 'tag.pickingCard' }[tg.kind];
    return { kind: tg.kind, text: t(key, { n: tg.n ?? '' }) };
  };
  const activeSeat = (pid: string) => view.activeId === pid && !showdown && view.phase !== 'LAST_CALL' && view.phase !== 'INITIAL_PEEK';
  const clockOf = (pid: string) => (tdl && view.settings.turnTimeoutSeconds && activeSeat(pid) ? countdown(tdl, view.settings.turnTimeoutSeconds * 1000, sNow).frac : null);

  // ---------------------------------------------------------------- prompt and timer
  const timerOf = (untilMs: number, totalMs: number, warn: boolean, clock: 'server' | 'local' = 'server') => {
    const c = countdown(untilMs, totalMs, clock === 'server' ? sNow : now);
    return { frac: c.frac, secs: c.secs, warn };
  };
  let prompt = '';
  let timer: { frac: number; secs: number; warn: boolean } | null = null;
  let timerInText = true;
  const lastCallTimer = () =>
    view.lastCallUntilMs && !view.pendingGives.length ? timerOf(view.lastCallUntilMs, view.settings.finalJumpSeconds * 1000, true) : null;
  const myTurnTimer = () => {
    if (!tdl || !view.settings.turnTimeoutSeconds) return null;
    const c = countdown(tdl, view.settings.turnTimeoutSeconds * 1000, sNow);
    return { frac: c.frac, secs: c.secs, warn: c.secs <= 5 };
  };
  const listFmt = (names: string[]) => {
    try {
      return new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);
    } catch {
      return names.join(', ');
    }
  };
  if (holdP !== null) {
    prompt = t('p.holdStop');
    timer = { frac: holdP, secs: 0, warn: true };
    timerInText = false;
  } else if (armed) {
    prompt = t('p.armed', { rank: view.discardTop ? cardLabel(view.discardTop).slice(0, -1) : '?' });
    timer = view.phase === 'LAST_CALL' ? lastCallTimer() : null;
  } else if (myWrong && view.reveals.length) {
    const rv = view.reveals.find((r) => same(r.ref, myWrong.ref)) ?? view.reveals[0]!;
    const c = countdown(rv.untilMs, WRONG_JUMP_REVEAL_MS, sNow);
    prompt = t('p.wrong', { n: c.secs });
    timer = { frac: c.frac, secs: c.secs, warn: true };
    timerInText = false;
  } else {
    switch (mode) {
      case 'peekPick':
        prompt = t('p.pick2');
        break;
      case 'peekWait':
        if (peek?.initial) {
          prompt = t('p.memorize');
          timer = timerOf(peek.startedAt + peek.durationMs, peek.durationMs, false, 'local');
        } else {
          const waiting = view.players.filter((p) => !p.peeked).map((p) => nameOf(p.id));
          prompt = waiting.length ? t('p.waitOthers', { names: listFmt(waiting) }) : t('p.roundStarts');
        }
        break;
      case 'give':
        prompt = t('p.give', { name: nameOf(giveMine!.receiver) });
        timer = timerOf(giveMine!.deadlineMs, view.settings.giveSeconds * 1000, false);
        break;
      case 'lastCall':
        if (view.pendingGives.length) prompt = t('p.waitGive', { name: nameOf(view.pendingGives[0]!.giver) });
        else {
          prompt = t('p.lastCall');
          timer = lastCallTimer();
        }
        break;
      case 'choose':
        prompt = view.phase === 'FINAL_TURNS' ? t('p.final', { name: nameOf(view.stopCaller ?? '') }) : view.discardTop ? t('p.turn') : t('p.firstCard');
        timer = myTurnTimer();
        break;
      case 'take': {
        const own = sel.find((r) => r.playerId === view.you);
        prompt = own && view.discardTop ? t('p.goesOut', { n: own.slot + 1, card: cardLabel(view.discardTop) }) : t('p.take');
        timer = myTurnTimer();
        break;
      }
      case 'holding': {
        const own = sel.find((r) => r.playerId === view.you);
        const held = view.held;
        if (own && held) prompt = t('p.goesOut', { n: own.slot + 1, card: cardLabel(held) });
        else if (held && held.rank >= 11) prompt = t(held.rank === 11 ? 'p.useJ' : held.rank === 12 ? 'p.useQ' : 'p.useK', { n: cardPoints(held) });
        else prompt = t('p.holding');
        timer = myTurnTimer();
        break;
      }
      case 'look':
        prompt = lookNeed === 2 && sel.length ? t('p.picked', { n: sel.length, total: 2 }) : t('p.pickAny');
        timer = myTurnTimer();
        break;
      case 'pswap':
        if (peek && !peek.initial) {
          prompt = t('p.peekThenSwap');
          timer = timerOf(peek.startedAt + peek.durationMs, peek.durationMs, false, 'local');
        } else {
          prompt = sel.length === 2 ? t('p.pswapReady') : t('p.pswap');
          timer = myTurnTimer();
        }
        break;
      case 'watch':
        if (peek && !peek.initial) {
          prompt = t('p.peekSee');
          timer = timerOf(peek.startedAt + peek.durationMs, peek.durationMs, false, 'local');
        } else if (giveToMe) {
          prompt = t('p.incoming', { name: nameOf(giveToMe.giver) });
          timer = timerOf(giveToMe.deadlineMs, view.settings.giveSeconds * 1000, false);
        } else prompt = view.holding || view.phase === 'POWER_PENDING' ? t('p.deciding', { name: nameOf(view.activeId) }) : t('p.playing', { name: nameOf(view.activeId) });
        break;
      case 'result':
        prompt = t('p.ready', { n: view.players.filter((p) => p.acked).length, total: view.players.length });
        break;
      case 'over':
        break;
    }
  }
  // The seconds are shown but not announced: a live region that changes every second would talk non stop.
  const promptSecs = timer && timerInText ? t('p.secs', { text: '', n: timer.secs }) : '';

  // ---------------------------------------------------------------- caption above the piles
  const lastLog = view.log[view.log.length - 1];
  const logText = lastLog
    ? t(`log.${lastLog.code}`, { a: nameOf(lastLog.a ?? ''), b: nameOf(lastLog.b ?? ''), c: nameOf(lastLog.c ?? ''), card: lastLog.card ? cardLabel(lastLog.card) : '', n: lastLog.n ?? '' })
    : '';
  let caption: { text: string; pill: boolean } | null = null;
  if (!armed && !showdown && view.phase !== 'INITIAL_PEEK') {
    if (view.phase === 'LAST_CALL') caption = { text: t('cap.lastCall'), pill: true };
    else if (view.phase === 'FINAL_TURNS') caption = { text: view.activeId === view.you ? t('cap.finalYou') : t('cap.finalLeft', { n: finalTurnsLeft(view) }), pill: true };
    else if (!view.discardTop && mode === 'choose') caption = { text: t('cap.firstCard'), pill: false };
    else if (logText && !view.holding && !(peek && !peek.initial)) caption = { text: logText, pill: false };
  }

  // ---------------------------------------------------------------- actions
  const ownSel = sel.find((r) => r.playerId === view.you);
  // Before the first card lands there is nothing to match: say when Jump opens.
  const beforeFirstCard = !view.discardTop && view.phase !== 'ROUND_END' && view.phase !== 'GAME_END';
  const jumpBtn: BarButton = canJump(view)
    ? { kind: 'jump', label: t('btn.jump'), onClick: toggleJump }
    : { kind: 'off', label: beforeFirstCard ? t('btn.jumpOff') : t('btn.jump') };
  let buttons: BarButton[] = [];
  const skipBtn: BarButton = { kind: 'secondary', label: t('btn.skip'), width: 100, onClick: () => sendAction({ type: 'powerSwap', skip: true }) };
  if (armed) buttons = [{ kind: 'light', label: t('btn.cancel'), onClick: disarm }];
  else
    switch (mode) {
      case 'peekPick':
        buttons = [{ kind: 'primary', label: t('btn.lookThese'), disabled: sel.length !== 2, onClick: () => sendAction({ type: 'peekInitial', slots: [sel[0]!.slot, sel[1]!.slot] }) }];
        break;
      case 'peekWait':
        buttons = peek?.initial ? [{ kind: 'off', label: t('btn.hiding', { n: timer?.secs ?? 0 }) }] : [{ kind: 'off', label: t('btn.jumpOff') }];
        break;
      case 'give':
        buttons = [
          { kind: 'primary', label: ownSel ? t('btn.giveN', { n: ownSel.slot + 1 }) : t('btn.give'), disabled: !ownSel, onClick: () => sendAction({ type: 'giveCard', slot: ownSel!.slot }) },
          { ...jumpBtn, width: 112 },
        ];
        break;
      case 'choose':
        buttons = canStop(view)
          ? [{ kind: 'stop', label: t('btn.stop'), sub: holdP !== null ? t('btn.keepHolding') : t('btn.hold'), width: 108 }, jumpBtn]
          : [jumpBtn];
        break;
      case 'take':
        buttons = [
          { kind: 'secondary', label: t('btn.back'), width: 76, onClick: () => { setTakeMode(false); setSel([]); } },
          { kind: 'primary', label: t('btn.swap'), disabled: !ownSel, onClick: () => sendAction({ type: 'takeDiscard', slot: ownSel!.slot }) },
          { ...jumpBtn, width: 112 },
        ];
        break;
      case 'holding': {
        const held = view.held;
        buttons = ownSel
          ? [
              { kind: 'secondary', label: t('btn.back'), width: 76, onClick: () => setSel([]) },
              { kind: 'primary', label: t('btn.swapCard', { n: ownSel.slot + 1 }), onClick: () => sendAction({ type: 'swapDrawn', slot: ownSel.slot }) },
              { ...jumpBtn, width: 112 },
            ]
          : [
              { kind: 'light', label: held && held.rank >= 11 ? t('btn.discardPeek') : t('btn.discardCard', { card: held ? cardLabel(held) : '' }), onClick: () => sendAction({ type: 'discardDrawn' }) },
              { ...jumpBtn, width: 118 },
            ];
        break;
      }
      case 'look':
        buttons = [
          skipBtn,
          { kind: 'primary', label: lookNeed === 2 ? t('btn.lookAt2') : t('btn.look'), disabled: sel.length !== lookNeed, onClick: () => sendAction({ type: 'powerLook', targets: sel }) },
          { ...jumpBtn, width: 112 },
        ];
        break;
      case 'pswap': {
        const ok = sel.length === 2 && sel.every((r) => slotOf(r)?.state !== 'empty');
        buttons = [
          skipBtn,
          ok
            ? { kind: 'primary', label: t('btn.swap'), onClick: () => sendAction({ type: 'powerSwap', first: sel[0]!, second: sel[1]! }) }
            : { kind: 'off', label: t('btn.pick2') },
          { ...jumpBtn, width: 112 },
        ];
        break;
      }
      case 'watch':
      case 'lastCall':
        buttons = [jumpBtn];
        break;
      case 'result': {
        const nextBtn: BarButton = me.acked
          ? { kind: 'off', label: t('p.waitHostNext') }
          : { kind: 'primary', label: t('btn.next'), onClick: () => sendAction({ type: 'ackRound' }) };
        if (isHost && view.settings.continueAfterLoss) buttons = [{ kind: 'secondary', label: t('btn.endGame'), width: 130, onClick: () => setDialog('end') }, me.acked ? { kind: 'secondary', label: t('btn.forceShort'), onClick: () => hostCmd('forceNext') } : nextBtn];
        else if (isHost) buttons = [{ kind: 'secondary', label: t('btn.forceShort'), width: 116, onClick: () => hostCmd('forceNext') }, nextBtn];
        else buttons = [nextBtn];
        break;
      }
      case 'over':
        buttons = [{ kind: 'primary', label: t('final.backToStandings'), onClick: () => setShowHands(false) }];
        break;
    }

  if (mode === 'over' && !showHands) {
    return (
      <>
        <FinalStandings onSeeHands={() => setShowHands(true)} onLeave={leaveRoom} />
      </>
    );
  }

  // ---------------------------------------------------------------- render
  const myTurnBox = ['choose', 'take', 'holding', 'look', 'pswap', 'give', 'peekPick'].includes(mode) && !armed;
  const stopHold = {
    onComplete: () => {
      setHoldP(null);
      sendAction({ type: 'callStop' });
    },
    onFallback: () => setDialog('stop'),
    onProgress: setHoldP,
  };
  const header = showdown && lr ? t('hdr.roundResult', { n: lr.round }) : t('hdr.round', { n: view.round });
  return (
    <div className="stage-wrap" ref={wrapRef}>
      <div
        className={`stage ${armed ? 'armed' : ''}`}
        style={{ width: L.W, height: L.H, transform: `translate(${box.left + L.offsetX}px, ${box.top + L.offsetY}px) scale(${L.scale})` }}
        aria-hidden={sheet !== null || dialog !== null ? true : undefined}
      >
        <TableHeader title={header} code={s.code} onScores={() => setSheet('scores')} onMenu={() => setSheet('menu')} />
        <Toast inStage />
        <div className="ring" aria-hidden style={{ left: L.ring.x, top: L.ring.y, width: L.ring.w, height: L.ring.h }} />
        <section aria-label={t('aria.opponents')}>
          {others.map((p, i) => {
            const seat = L.seats[i]!;
            // Seats across the top sit close together: there the score alone, without "/60".
            const crowdedTop = seat.side === 'top' && others.length >= 6;
            const score = showdown && !crowdedTop ? `${p.score}/${threshold}` : String(p.score);
            const tagMax = seat.side === 'top' ? L.topTagW : undefined;
            return (
              <Seat
                key={p.id}
                p={p}
                stageW={L.W}
                tagMax={tagMax}
                name={nameOf(p.id)}
                score={score}
                scoreWarn={p.score >= threshold * 0.8 || p.lostAtRound !== null}
                seat={seat}
                active={activeSeat(p.id)}
                offline={!(s.players.find((x) => x.id === p.id)?.connected ?? true)}
                clock={clockOf(p.id)}
                tag={armed ? null : seatTagOf(p.id)}
                slot={slot}
              />
            );
          })}
        </section>
        <Piles
          L={L}
          view={view}
          mode={mode}
          armed={armed}
          caption={caption}
          sel={sel}
          peek={peek && !peek.initial ? peek : null}
          peekFrac={peekBar}
          nameOf={nameOf}
          onDraw={() => sendAction({ type: 'drawDeck' })}
          onTake={() => {
            setTakeMode((x) => !x);
            setSel([]);
          }}
          onDiscardDrawn={() => sendAction({ type: 'discardDrawn' })}
          showdown={showdown}
        />
        <div className="sr-only" aria-live="polite">
          {logText}
        </div>
        <Hand L={L} me={me} slot={slot} boxed={myTurnBox} threshold={threshold} added={showdown && lr ? lr.totals[me.id] ?? null : null} eightHint={!!peek?.initial && peek.cards.some((c) => c.rank === 8)} />
        <div className={`prompt ${timer?.warn ? 'warn' : ''}`} style={{ top: L.promptY }} role="status">
          <span>
            {prompt}
            {promptSecs && <span aria-hidden>{promptSecs}</span>}
          </span>
          {timer && (
            <span className="timer" aria-hidden>
              <i style={{ width: `${timer.frac * 100}%` }} />
            </span>
          )}
        </div>
        <ActionBar rect={L.bar} buttons={buttons} stopHold={stopHold} holding={holdP !== null} />
        {s.status !== 'open' && (
          // Offline (S07): the table stays visible but dim and inert until the socket is back.
          <div className="net-scrim" role="status">
            <div className="toast cost in-stage net-toast">
              <OfflineIcon />
              {t('net.seatSafe')}
            </div>
            <p className="net-note" style={{ top: L.labelY + 20 }}>
              {t('net.comeBack')}
            </p>
          </div>
        )}
      </div>
      {sheet === 'menu' && (
        <MenuSheet
          onClose={() => setSheet(null)}
          onScores={() => setSheet('scores')}
          onHelp={() => setSheet('help')}
          onLanguage={() => setSheet('lang')}
          onEnd={() => {
            setSheet(null);
            setDialog('end');
          }}
          onLeave={() => {
            setSheet(null);
            setDialog('leave');
          }}
        />
      )}
      {sheet === 'scores' && <ScoresSheet onClose={() => setSheet(null)} />}
      {sheet === 'lang' && <LanguageSheet onClose={() => setSheet(null)} />}
      {sheet === 'help' && <HelpSheet onClose={() => setSheet(null)} />}
      {dialog === 'end' && (
        <Dialog
          title={t('confirm.endTitle')}
          body={t('confirm.endBody')}
          confirm={t('btn.endGame')}
          cancel={t('confirm.keep')}
          onConfirm={() => {
            hostCmd('endGame');
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'leave' && <LeaveDialog onClose={() => setDialog(null)} />}
      {dialog === 'stop' && (
        <Dialog
          title={t('confirm.stopTitle')}
          body={t('confirm.stopBody')}
          confirm={t('confirm.stopYes')}
          cancel={t('btn.cancel')}
          danger={false}
          onConfirm={() => {
            setDialog(null);
            if (canStop(view)) sendAction({ type: 'callStop' });
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function LeaveDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Dialog
      title={t('confirm.leaveTitle')}
      body={t('confirm.leaveBody')}
      confirm={t('menu.leaveGame')}
      cancel={t('confirm.stay')}
      onConfirm={() => {
        onClose();
        leaveRoom();
      }}
      onClose={onClose}
    />
  );
}
