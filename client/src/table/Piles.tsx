import type { PlayerView, SlotRef } from '@shared/types';
import { CardView, cardLabel, cardName } from '../components/Card';
import type { PeekState } from '../store';
import { useStore } from '../store';
import { useT } from '../useT';
import type { Rect, TableLayout } from './layout';
import type { Mode } from './model';

const at = (r: Rect) => ({ position: 'absolute' as const, left: r.x, top: r.y });
const powerKey = (rank: number) => (rank === 11 ? 'J' : rank === 12 ? 'Q' : 'K');

/** Deck, discard pile, the drawn card, a peek panel or the showdown result, plus the caption above them. */
export function Piles({
  L,
  view,
  mode,
  armed,
  caption,
  sel,
  peek,
  peekFrac,
  nameOf,
  onDraw,
  onTake,
  onDiscardDrawn,
  showdown,
}: {
  L: TableLayout;
  view: PlayerView;
  mode: Mode;
  armed: boolean;
  caption: { text: string; pill: boolean } | null;
  sel: SlotRef[];
  /** A power peek (not the opening one) to show large. */
  peek: PeekState | null;
  peekFrac: number | null;
  nameOf: (id: string) => string;
  onDraw: () => void;
  onTake: () => void;
  onDiscardDrawn: () => void;
  showdown: boolean;
}) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const top = view.discardTop;
  const pileLabel = (r: Rect, text: string, extra = '') => (
    <div className={`pile-label ${extra}`} style={{ left: r.x - 30, top: L.labelY, width: r.w + 60 }}>
      {text}
    </div>
  );
  const centerLabel = (text: string, extra = '') => (
    <div className={`pile-label ${extra}`} style={{ left: L.deck.x - 40, top: L.labelY, width: L.discard.x + L.discard.w - L.deck.x + 80 }}>
      {text}
    </div>
  );
  const captionEl = caption && (
    <div className={`caption ${caption.pill ? 'pill' : ''}`} style={{ left: L.caption.x, top: L.caption.y, width: L.caption.w, height: L.caption.h }}>
      <span>{caption.text}</span>
    </div>
  );

  // Showdown: the lowest hand in the middle.
  if (showdown) {
    const lr = view.lastRound;
    if (!lr) return null;
    const pts = lr.winners.length ? lr.totals[lr.winners[0]!] : 0;
    // Continue mode: say once, in the round where it happened, that someone is out and the game goes on.
    const lost = view.players.filter((p) => lr.newlyLost.includes(p.id));
    const showOut = view.phase === 'ROUND_END' && view.settings.continueAfterLoss && lost.length > 0;
    const best = Math.min(...view.players.filter((p) => p.lostAtRound === null).map((p) => p.score));
    const leaders = view.players.filter((p) => p.lostAtRound === null && p.score === best).map((p) => nameOf(p.id));
    const width = L.discard.x + L.discard.w - L.deck.x + 60;
    return (
      <>
        <div className="showdown-center" style={{ left: L.deck.x - 30, top: L.deck.y - 10, width }}>
          <div className="small brass">{t('show.lowest')}</div>
          <div className="winner-name">{lr.winners.map(nameOf).join(' · ')}</div>
          <div className="small">{t('show.points', { n: pts ?? 0 })}</div>
        </div>
        {showOut && (
          <div className="out-banner" role="status" style={{ left: L.deck.x - 8, top: L.labelY + 24, width: L.discard.x + L.discard.w - L.deck.x + 16 }}>
            {t('show.out', { lost: lost.map((p) => nameOf(p.id)).join(', '), n: lost[0]!.score, lead: leaders.join(', ') || '?' })}
          </div>
        )}
      </>
    );
  }

  // Jump armed: only the discard, large and centred.
  if (armed && top) {
    const r = L.discardArmed;
    return (
      <>
        <div className="pile-label brass" style={{ left: r.x - 8, top: r.y - 20, width: r.w + 16 }}>
          {t('pile.matchThis')}
        </div>
        <CardView w={r.w} h={r.h} card={top} label={t('aria.discardPile', { card: cardName(lang, top) })} style={at(r)} className="match" />
      </>
    );
  }

  // A power peek covers the piles.
  if (peek) {
    const P = L.peekPanel;
    const two = peek.cards.length > 1;
    const cw = Math.floor((two ? (P.w - 36) / 2 : Math.min(P.w - 40, L.discard.w * 1.06)) * L.peekScale);
    const ch = Math.floor((cw * L.discard.h) / L.discard.w);
    const whose = (r: SlotRef) =>
      two
        ? t('pile.slot', { name: r.playerId === view.you ? t('you.label') : nameOf(r.playerId), n: r.slot + 1 })
        : r.playerId === view.you
          ? t('aria.yourSlot', { n: r.slot + 1 })
          : t('pile.cardOf', { name: nameOf(r.playerId), n: r.slot + 1 });
    return (
      <>
        <div className="peek-panel" style={{ left: P.x, top: P.y, width: P.w }}>
          <div className="peek-cards">
            {peek.cards.map((c, i) => (
              <div key={i} className="peek-one">
                <div className="peek-title">{whose(peek.refs[i]!)}</div>
                <CardView w={cw} h={ch} card={c} label={`${whose(peek.refs[i]!)}, ${cardName(lang, c)}`} />
              </div>
            ))}
          </div>
          {peekFrac !== null && (
            <span className="timer small" aria-hidden>
              <i style={{ width: `${peekFrac * 100}%` }} />
            </span>
          )}
        </div>
      </>
    );
  }

  const myTurn = mode === 'choose' || mode === 'take';
  const deckCard = (r: Rect, dim = false) =>
    mode === 'choose' ? (
      <CardView w={r.w} h={r.h} card={null} label={t('aria.draw', { n: view.deckCount })} onClick={onDraw} style={at(r)} selected={!top} />
    ) : (
      <CardView w={r.w} h={r.h} card={null} label={t('aria.deck', { n: view.deckCount })} style={at(r)} dim={dim} />
    );

  // Someone holds a drawn card.
  if (view.holding) {
    const D = L.drawn;
    if (view.held) {
      const held = view.held;
      const power = held.rank >= 11;
      return (
        <>
          <CardView w={D.deck.w} h={D.deck.h} card={null} label={t('aria.deck', { n: view.deckCount })} style={at(D.deck)} dim className="ghost" />
          <div className="pile-label" style={{ left: D.deck.x - 30, top: D.deck.y + D.deck.h + 6, width: D.deck.w + 60 }}>
            {t('pile.deck', { n: view.deckCount })}
          </div>
          <button
            type="button"
            className="drop-zone"
            style={{ left: D.zone.x, top: D.zone.y, width: D.zone.w, height: D.zone.h }}
            onClick={onDiscardDrawn}
            aria-label={power ? t('btn.discardPeek') : t('aria.discardDrawn', { card: cardName(lang, held) })}
          >
            <span>{t('center.discard')}</span>
            {power && <span className="brass">{t('pile.andPeek')}</span>}
          </button>
          <div className="pile-label" style={{ left: D.card.x - 40, top: D.labelY, width: D.card.w + 80 }}>
            {t('pile.youDrew')}
          </div>
          <CardView w={D.card.w} h={D.card.h} card={held} label={`${t('aria.drawn')}, ${cardName(lang, held)}`} style={at(D.card)} className="drawn" />
        </>
      );
    }
    const dw = Math.round(L.deck.w * 1.0);
    const dh = Math.round(L.deck.h * 1.0);
    const r = D.inline ? D.card : { x: Math.round(L.W / 2 - dw / 2), y: D.card.y, w: dw, h: dh };
    return (
      <>
        <CardView w={L.deck.w} h={L.deck.h} card={null} label={t('aria.deck', { n: view.deckCount })} style={at(D.inline ? D.deck : L.deck)} dim className="ghost" />
        {top && !D.inline && <CardView w={L.discard.w} h={L.discard.h} card={top} label={t('aria.discardPile', { card: cardName(lang, top) })} style={at(L.discard)} dim />}
        <CardView w={r.w} h={r.h} card={null} label={t('pile.drewCard', { name: nameOf(view.activeId) })} style={at(r)} className="drawn" />
        <div className="pile-label" style={{ left: r.x - 60, top: r.y + r.h + 6, width: r.w + 120 }}>
          {t('pile.drewCard', { name: nameOf(view.activeId) })}
        </div>
      </>
    );
  }

  // Normal piles.
  const takeLabel = top ? (mode === 'take' ? t('pile.taking', { card: cardLabel(top) }) : t('pile.take', { card: cardLabel(top) })) : t('center.discard');
  let labels: JSX.Element | null = null;
  if (myTurn) labels = (
    <>
      {pileLabel(L.deck, mode === 'take' ? t('pile.deck', { n: view.deckCount }) : t('pile.draw', { n: view.deckCount }))}
      {pileLabel(L.discard, takeLabel)}
    </>
  );
  else if (mode === 'peekPick') {
    const me = view.players.find((p) => p.id === view.you)!;
    labels = centerLabel(t('pile.memorize', { n: me.cardCount }));
  } else if (mode === 'peekWait') labels = centerLabel(t('p.roundStarts'));
  else if (mode === 'look' && top) labels = pileLabel(L.discard, t(view.power?.kind === 'K' ? 'pile.peekAt2' : 'pile.peekAt1', { power: t(`power.${powerKey(top.rank)}`) }), 'brass');
  else if (mode === 'pswap' && sel.length === 2) {
    const nm = (r: SlotRef) => t('pile.slot', { name: r.playerId === view.you ? t('you.label') : nameOf(r.playerId), n: r.slot + 1 });
    labels = pileLabel(L.discard, t('pile.pair', { a: nm(sel[0]!), b: nm(sel[1]!) }), 'brass wide');
  }

  return (
    <section aria-label={t('aria.piles')}>
      {captionEl}
      {deckCard(L.deck)}
      {top ? (
        mode === 'choose' || mode === 'take' ? (
          <CardView w={L.discard.w} h={L.discard.h} card={top} label={t('aria.take', { card: cardName(lang, top) })} onClick={onTake} style={at(L.discard)} selected={mode === 'take'} />
        ) : (
          <CardView w={L.discard.w} h={L.discard.h} card={top} label={t('aria.discardPile', { card: cardName(lang, top) })} style={at(L.discard)} />
        )
      ) : (
        <CardView w={L.discard.w} h={L.discard.h} card={null} empty emptyText={t('pile.empty')} label={t('aria.discardEmpty')} style={at(L.discard)} />
      )}
      {labels}
    </section>
  );
}
