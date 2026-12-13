import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerViewPlayer, SlotRef, SlotView } from '@shared/types';
import { CardView, StaticCard, cardLabel } from './Card';
import { hostCmd, leaveRoom, sendAction, serverNow, setSound, useStore, setLang } from './store';
import { useT } from './useT';
import { ResultPanel } from './Results';

const JUMP_ARM_MS = 4000;
const same = (a: SlotRef, b: SlotRef) => a.playerId === b.playerId && a.slot === b.slot;

function useNow(active: boolean, ms = 100) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return Date.now();
}

type Mode = 'peek2' | 'peekWait' | 'give' | 'choose' | 'take' | 'holding' | 'look' | 'pswap' | 'watch' | 'result';

export function Table() {
  const t = useT();
  const s = useStore((x) => x);
  const view = s.view!;
  const me = view.players.find((p) => p.id === view.you)!;
  const nameOf = (id: string) => s.players.find((p) => p.id === id)?.name ?? '?';
  const myTurn = view.activeId === view.you;
  const isHost = s.hostId === s.playerId;

  const [sel, setSel] = useState<SlotRef[]>([]);
  const [takeMode, setTakeMode] = useState(false);
  const [armedUntil, setArmedUntil] = useState(0);
  const [scoresOpen, setScoresOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const giveMine = view.pendingGives.find((g) => g.giver === view.you);
  const showdown = view.phase === 'ROUND_END' || view.phase === 'GAME_END';

  let mode: Mode = 'watch';
  if (showdown) mode = 'result';
  else if (view.phase === 'INITIAL_PEEK') mode = me.peeked ? 'peekWait' : 'peek2';
  else if (giveMine) mode = 'give';
  else if (myTurn && (view.phase === 'AWAIT_ACTION' || view.phase === 'FINAL_TURNS')) mode = takeMode ? 'take' : 'choose';
  else if (myTurn && view.phase === 'HOLDING_DRAWN') mode = 'holding';
  else if (myTurn && view.phase === 'POWER_PENDING' && view.power) mode = view.power.stage === 'look' ? 'look' : 'pswap';

  const powerKind = view.power?.kind;
  const needLook = powerKind === 'K' ? 2 : 1;
  const armed = armedUntil > Date.now() && !showdown;
  const peekActive = !!s.peek && s.peek.startedAt + s.peek.durationMs > Date.now();
  const gateMs = Math.max(0, view.jump.drawGateUntilMs - serverNow());
  const flashLive = !!s.flash && s.flash.until > Date.now();
  const needTick = peekActive || armed || gateMs > 0 || flashLive || view.reveals.length > 0 || !!giveMine || mode === 'result';
  useNow(needTick, 100);

  // Reset local selection when the situation changes.
  const resetKey = `${view.phase}|${view.activeId}|${view.round}|${view.power?.stage ?? ''}|${giveMine?.id ?? ''}`;
  useEffect(() => {
    setSel([]);
    setTakeMode(false);
  }, [resetKey]);
  useEffect(() => {
    if (s.peek) setSel([]);
  }, [s.peek]);
  const armTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(armTimer.current), []);

  // J can only swap one card: preselect it.
  const lookedRefs = view.power?.looked ?? [];
  useEffect(() => {
    if (mode === 'pswap' && lookedRefs.length === 1) setSel((cur) => (cur.some((r) => same(r, lookedRefs[0]!)) ? cur : [lookedRefs[0]!, ...cur.filter((r) => r.playerId === view.you)]));
  }, [mode, lookedRefs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleJump = () => {
    clearTimeout(armTimer.current);
    if (armed) return setArmedUntil(0);
    setArmedUntil(Date.now() + JUMP_ARM_MS);
    armTimer.current = setTimeout(() => setArmedUntil(0), JUMP_ARM_MS);
  };

  const onSlotTap = (ref: SlotRef, sv: SlotView) => {
    if (sv.state === 'empty') return;
    if (armed) {
      if (sv.state !== 'down') return;
      sendAction({ type: 'jump', target: ref, expectedVersion: sv.version });
      clearTimeout(armTimer.current);
      setArmedUntil(0);
      return;
    }
    const own = ref.playerId === view.you;
    switch (mode) {
      case 'peek2':
        if (!own || sv.state !== 'down') return;
        setSel((cur) => (cur.some((r) => same(r, ref)) ? cur.filter((r) => !same(r, ref)) : cur.length >= 2 ? [cur[1]!, ref] : [...cur, ref]));
        break;
      case 'give':
      case 'take':
      case 'holding':
        if (own && sv.state === 'down') setSel([ref]);
        break;
      case 'look':
        if (sv.state !== 'down') return;
        setSel((cur) => (cur.some((r) => same(r, ref)) ? cur.filter((r) => !same(r, ref)) : cur.length >= needLook ? [...cur.slice(1), ref] : [...cur, ref]));
        break;
      case 'pswap':
        if (lookedRefs.some((r) => same(r, ref))) setSel((cur) => [ref, ...cur.filter((r) => r.playerId === view.you)]);
        else if (own && sv.state === 'down') setSel((cur) => [...cur.filter((r) => r.playerId !== view.you), ref]);
        break;
    }
  };

  const ownSel = sel.find((r) => r.playerId === view.you);
  const lookSel = sel.find((r) => r.playerId !== view.you);

  // ---- render helpers
  const peekFace = (ref: SlotRef) => {
    if (!s.peek || !peekActive) return null;
    const i = s.peek.refs.findIndex((r) => same(r, ref));
    return i >= 0 ? s.peek.cards[i]! : null;
  };
  const renderSlot = (p: PlayerViewPlayer, i: number, size: 'hand' | 'mini') => {
    const sv = p.slots[i]!;
    const ref = { playerId: p.id, slot: i };
    const pf = peekFace(ref);
    const face = pf ?? (sv.state === 'up' ? sv.card ?? null : null);
    const fl = s.flash && flashLive && same(s.flash.ref, ref) ? (s.flash.ok ? 'ok' : 'bad') : null;
    const isRevealed = view.reveals.some((r) => same(r.ref, ref));
    return (
      <CardView
        key={i}
        size={size}
        state={pf ? 'up' : sv.state}
        card={face}
        selected={sel.some((r) => same(r, ref))}
        marked={lookedRefs.some((r) => same(r, ref))}
        revealed={isRevealed}
        flash={fl}
        ring={pf && s.peek ? { startedAt: s.peek.startedAt, durationMs: s.peek.durationMs } : null}
        onClick={() => onSlotTap(ref, sv)}
        label={`${nameOf(p.id)} ${i + 1}`}
      />
    );
  };

  // Opponents in seat order starting after me.
  const myIdx = view.players.findIndex((p) => p.id === view.you);
  const others = useMemo(() => [...view.players.slice(myIdx + 1), ...view.players.slice(0, myIdx)], [view.players, myIdx]);

  // ---- instruction
  let instruction = '';
  if (armed) instruction = t('ins.jump');
  else
    switch (mode) {
      case 'peek2': instruction = t('ins.peek2'); break;
      case 'peekWait': instruction = peekActive ? t('ins.peekLook') : t('ins.peekWait'); break;
      case 'give': instruction = t('ins.give', { name: nameOf(giveMine!.receiver) }); break;
      case 'choose': instruction = gateMs > 0 ? t('ins.waitDraw') : view.phase === 'FINAL_TURNS' ? t('ins.final') : t('ins.yourTurn'); break;
      case 'take': instruction = t('ins.take'); break;
      case 'holding': instruction = t('ins.holding'); break;
      case 'look': instruction = t(`ins.look${powerKind}`); break;
      case 'pswap': instruction = t('ins.pswap'); break;
      case 'watch': instruction = view.phase === 'FINAL_TURNS' && !myTurn ? `${t('ins.final')}: ${nameOf(view.activeId)}` : t('ins.wait', { name: nameOf(view.activeId) }); break;
      default: break;
    }

  const logLine = (i: number) => {
    const e = view.log[view.log.length - 1 - i];
    if (!e) return '';
    return t(`log.${e.code}`, { a: nameOf(e.a ?? ''), b: nameOf(e.b ?? ''), card: e.card ? cardLabel(e.card) : '', n: e.n ?? '' });
  };

  const canJump = view.jump.open && !!view.discardTop && view.phase !== 'INITIAL_PEEK';
  const handCols = me.slots.length > 4 ? 3 : 2;

  return (
    <div className={`table ${armed ? 'armed' : ''}`}>
      <header className="hdr">
        <span className="code">{s.code}</span>
        <span className="rnd">{t('hdr.round', { n: view.round })}</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => setScoresOpen((o) => !o)} aria-expanded={scoresOpen}>{t('hdr.scores')}</button>
        <button className="icon-btn" onClick={() => setSound(!s.sound)} aria-label={t('hdr.sound')} title={s.sound ? t('hdr.soundOn') : t('hdr.soundOff')}>{s.sound ? '🔊' : '🔇'}</button>
        <button className="icon-btn" onClick={() => setLang(s.lang === 'en' ? 'pt-BR' : 'en')} aria-label="Language">{t('lang.switch')}</button>
        <button className="icon-btn" onClick={() => setMenuOpen((o) => !o)} aria-label={t('hdr.menu')} aria-expanded={menuOpen}>⋯</button>
      </header>
      {menuOpen && (
        <div className="menu">
          {isHost && !showdown && <button className="btn" onClick={() => { hostCmd('skipTurn'); setMenuOpen(false); }}>{t('hdr.skipTurn')}</button>}
          {isHost && view.phase !== 'GAME_END' && <button className="btn" onClick={() => { hostCmd('endGame'); setMenuOpen(false); }}>{t('hdr.endGame')}</button>}
          <button className="btn ghost" onClick={leaveRoom}>{t('hdr.leave')}</button>
        </div>
      )}
      {scoresOpen && <ScoresPanel />}

      <section className="opps" aria-label="opponents">
        {others.map((p) => (
          <div key={p.id} className={`opp ${view.activeId === p.id && !showdown ? 'active' : ''} ${p.lostAtRound !== null ? 'lost' : ''}`}>
            <div className="opp-head">
              <strong>{nameOf(p.id)}</strong>
              <small>{t('opp.cards', { n: p.cardCount })}</small>
              {p.stopCalled && <span className="badge stop">{t('opp.stop')}</span>}
              {p.lostAtRound !== null && <span className="badge lostb">{t('score.lost')}</span>}
            </div>
            <div className="mini-grid">{p.slots.map((_, i) => renderSlot(p, i, 'mini'))}</div>
          </div>
        ))}
      </section>

      <section className="center" aria-label="piles">
        <div className="pile">
          <StaticCard back label={t('center.deck')} />
          <small>{t('center.deck')} {view.deckCount}</small>
        </div>
        {view.holding && (
          <div className="pile drawn">
            {view.held ? <StaticCard card={view.held} /> : <StaticCard back />}
            <small>{view.held ? cardLabel(view.held) : `${nameOf(view.activeId)} ${t('center.drawing')}`}</small>
          </div>
        )}
        <div className="pile">
          {view.discardTop ? <StaticCard card={view.discardTop} label={t('center.discard')} /> : <div className="card center empty" />}
          <small>{t('center.discard')} {view.discardCount}</small>
        </div>
      </section>

      <div className="log" aria-live="polite"><div>{logLine(0)}</div><div className="dim">{logLine(1)}</div></div>

      <section className={`hand ${view.activeId === view.you && !showdown ? 'active' : ''} cols${handCols}`} aria-label="your cards">
        {me.slots.map((_, i) => renderSlot(me, i, 'hand'))}
      </section>

      <div className={`instruction ${armed ? 'warn' : ''}`} role="status">{instruction}</div>

      {mode === 'result' ? (
        <ResultPanel />
      ) : (
        <nav className="actions">
          {mode === 'peek2' && <button className="btn primary" disabled={sel.length !== 2} onClick={() => sendAction({ type: 'peekInitial', slots: [sel[0]!.slot, sel[1]!.slot] })}>{t('btn.look')}</button>}
          {mode === 'give' && <button className="btn primary" disabled={!ownSel} onClick={() => sendAction({ type: 'giveCard', slot: ownSel!.slot })}>{t('btn.give')} {Math.max(0, Math.ceil((giveMine!.deadlineMs - serverNow()) / 1000))}s</button>}
          {mode === 'choose' && (
            <>
              <button className="btn primary" disabled={gateMs > 0} onClick={() => sendAction({ type: 'drawDeck' })}>{t('btn.draw')}{gateMs > 0 ? ` ${(gateMs / 1000).toFixed(1)}` : ''}</button>
              <button className="btn" disabled={gateMs > 0 || !view.discardTop} onClick={() => setTakeMode(true)}>{t('btn.take')}</button>
              {view.phase === 'AWAIT_ACTION' && <button className="btn warn" onClick={() => sendAction({ type: 'callStop' })}>{t('btn.stop')}</button>}
            </>
          )}
          {mode === 'take' && (
            <>
              <button className="btn primary" disabled={!ownSel} onClick={() => sendAction({ type: 'takeDiscard', slot: ownSel!.slot })}>{t('btn.swap')}</button>
              <button className="btn ghost" onClick={() => { setTakeMode(false); setSel([]); }}>{t('btn.cancel')}</button>
            </>
          )}
          {mode === 'holding' && (
            <>
              <button className="btn primary" disabled={!ownSel} onClick={() => sendAction({ type: 'swapDrawn', slot: ownSel!.slot })}>{t('btn.swap')}</button>
              <button className="btn" onClick={() => sendAction({ type: 'discardDrawn' })}>{t('btn.discard')}</button>
            </>
          )}
          {mode === 'look' && (
            <>
              <button className="btn primary" disabled={sel.length !== needLook} onClick={() => sendAction({ type: 'powerLook', targets: sel })}>{t('btn.look')}</button>
              <button className="btn ghost" onClick={() => sendAction({ type: 'powerSwap', skip: true })}>{t('btn.skipPower')}</button>
            </>
          )}
          {mode === 'pswap' && (
            <>
              <button className="btn primary" disabled={!ownSel || !lookSel} onClick={() => sendAction({ type: 'powerSwap', looked: lookSel!, mySlot: ownSel!.slot })}>{t('btn.swap')}</button>
              <button className="btn ghost" onClick={() => sendAction({ type: 'powerSwap', skip: true })}>{t('btn.skipPower')}</button>
            </>
          )}
          {canJump && (
            <button className={`btn jump ${armed ? 'on' : ''}`} onClick={toggleJump}>{armed ? t('btn.cancel') : t('btn.jump')}</button>
          )}
        </nav>
      )}
    </div>
  );
}

function ScoresPanel() {
  const t = useT();
  const s = useStore((x) => x);
  const view = s.view!;
  const max = view.settings.loseThreshold;
  return (
    <div className="scores" role="region" aria-label={t('hdr.scores')}>
      {view.players.map((p) => {
        const pct = Math.min(100, (p.score / max) * 100);
        const name = s.players.find((x) => x.id === p.id)?.name ?? '?';
        return (
          <div key={p.id} className="score-row">
            <span className="nm">{name}{p.lostAtRound !== null && <b className="badge lostb">{t('score.lost')}</b>}</span>
            <div className="bar"><i className={pct >= 80 ? 'hot' : pct >= 55 ? 'warm' : ''} style={{ width: `${pct}%` }} /></div>
            <span className="num">{t('score.of', { n: p.score, max })}</span>
          </div>
        );
      })}
    </div>
  );
}
