import { useEffect, useState } from 'react';
import type { Card as CardT } from '@shared/types';
import { RANK_LABELS } from '@shared/cards';

export const SUIT_SYMBOL: Record<CardT['suit'], string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const cardLabel = (c: CardT) => `${RANK_LABELS[c.rank]}${SUIT_SYMBOL[c.suit]}`;

function Face({ card }: { card: CardT }) {
  const red = card.suit === 'H' || card.suit === 'D';
  return (
    <div className={`face ${red ? 'red' : 'black'}`} aria-label={cardLabel(card)}>
      <span className="rk">{RANK_LABELS[card.rank]}</span>
      <span className="st">{SUIT_SYMBOL[card.suit]}</span>
      <span className="big">{SUIT_SYMBOL[card.suit]}</span>
    </div>
  );
}

export interface CardProps {
  state: 'empty' | 'down' | 'up';
  card?: CardT | null;
  size: 'hand' | 'mini' | 'center';
  selected?: boolean;
  marked?: boolean;
  flash?: 'ok' | 'bad' | null;
  revealed?: boolean;
  ring?: { startedAt: number; durationMs: number } | null;
  onClick?: () => void;
  label?: string;
}

/** A card with a flip animation. The face content is dropped shortly after it flips back. */
export function CardView({ state, card, size, selected, marked, flash, revealed, ring, onClick, label }: CardProps) {
  const [shown, setShown] = useState<CardT | null>(card ?? null);
  useEffect(() => {
    if (card) {
      setShown(card);
      return;
    }
    const id = setTimeout(() => setShown(null), 450);
    return () => clearTimeout(id);
  }, [card]);

  if (state === 'empty') return <div className={`card ${size} empty`} aria-hidden />;
  const up = state === 'up' && !!card;
  const cls = ['card', size, up ? 'up' : '', selected ? 'sel' : '', marked ? 'mark' : '', revealed ? 'rev' : '', flash ? `flash-${flash}` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" className={cls} onClick={onClick} aria-label={label ?? (up && card ? cardLabel(card) : 'card')} aria-pressed={selected}>
      <span className="inner">
        <span className="side back" />
        <span className="side front">{shown && <Face card={shown} />}</span>
      </span>
      {marked && <span className="eye" aria-hidden>👁</span>}
      {ring && (
        <svg className="ring" viewBox="0 0 36 36" key={ring.startedAt} aria-hidden>
          <circle cx="18" cy="18" r="15" pathLength="100" style={{ animationDuration: `${ring.durationMs}ms` }} />
        </svg>
      )}
    </button>
  );
}

/** Static card (not a button), used in the center area. */
export function StaticCard({ card, back, label }: { card?: CardT | null; back?: boolean; label?: string }) {
  return (
    <div className={`card center ${card && !back ? 'up' : ''}`} aria-label={label}>
      <span className="inner">
        <span className="side back" />
        <span className="side front">{card && <Face card={card} />}</span>
      </span>
    </div>
  );
}
