import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { Card as CardT } from '@shared/types';
import { RANK_LABELS } from '@shared/cards';
import { translate, type Lang } from '../i18n';

export const SUIT_SYMBOL: Record<CardT['suit'], string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
/** Short label such as 7♥, used in visible text. */
export const cardLabel = (c: CardT) => `${RANK_LABELS[c.rank]}${SUIT_SYMBOL[c.suit]}`;
/** Spoken name such as "7 of hearts". */
export const cardName = (lang: Lang, c: CardT) => translate(lang, 'card.name', { rank: RANK_LABELS[c.rank]!, suit: translate(lang, `suit.${c.suit}`) });

/** Visual states from the spec. Several can apply at once. */
export interface CardMarks {
  /** Valid target now: dashed brass outline. */
  target?: boolean;
  /** Selected: 4px brass outline, lifted. */
  selected?: boolean;
  /** Changed recently: 3px brass outline that fades. */
  changed?: boolean;
  /** You looked at it: light blue outline, only on your screen. */
  peeked?: boolean;
  /** Result of a jump on this card. */
  jump?: 'ok' | 'bad' | null;
  /** Not available now. */
  dim?: boolean;
}

export const cardRadius = (w: number) => Math.max(5, Math.round(w / 9));

function Face({ card, w }: { card: CardT; w: number }) {
  const red = card.suit === 'H' || card.suit === 'D';
  return (
    <span className={`face ${red ? 'red' : 'black'}`} aria-hidden>
      <span className="rk" style={{ fontSize: Math.round(w * 0.46) }}>{RANK_LABELS[card.rank]}</span>
      <span className="st" style={{ fontSize: Math.round(w * 0.42) }}>{SUIT_SYMBOL[card.suit]}</span>
    </span>
  );
}

export interface CardProps extends CardMarks {
  w: number;
  h: number;
  /** Face shown. null means face down. Pass a card only when this player may see it. */
  card: CardT | null;
  empty?: boolean;
  /** Text inside an empty slot ("?" while reserved for a give). */
  emptyText?: string;
  /** Accessible name. Must never contain a hidden card value. */
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  style?: CSSProperties;
  className?: string;
  /** Countdown bar inside the card (peek), 0..1 of time left. */
  bar?: number | null;
  children?: ReactNode;
}

/**
 * A card with a flip animation. Face data is kept only while the card is up, plus the length of the
 * flip back, then dropped from the DOM.
 */
export function CardView({ w, h, card, empty, emptyText, label, onClick, disabled, style, className, bar, children, ...m }: CardProps) {
  const [shown, setShown] = useState<CardT | null>(card);
  useEffect(() => {
    if (card) {
      setShown(card);
      return;
    }
    const id = setTimeout(() => setShown(null), 450);
    return () => clearTimeout(id);
  }, [card]);

  const base: CSSProperties = { width: w, height: h, borderRadius: cardRadius(w), ...style };
  if (empty) {
    return (
      <div className={`card empty ${className ?? ''}`} style={base} role="img" aria-label={label}>
        {emptyText && <span className="empty-text">{emptyText}</span>}
      </div>
    );
  }
  const up = !!card;
  const cls = [
    'card',
    up ? 'up' : 'down',
    m.target ? 'target' : '',
    m.selected ? 'sel' : '',
    m.changed ? 'changed' : '',
    m.peeked ? 'peeked' : '',
    m.jump ? `jump-${m.jump}` : '',
    m.dim ? 'dim' : '',
    onClick ? 'tap' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const inner = (
    <>
      <span className="inner" style={{ borderRadius: cardRadius(w) }}>
        <span className="side back" style={{ borderRadius: cardRadius(w) }}>
          <span className="diamond" style={{ width: Math.round(w * 0.32), height: Math.round(w * 0.32) }} />
        </span>
        <span className="side front" style={{ borderRadius: cardRadius(w) }}>
          {shown && <Face card={shown} w={w} />}
        </span>
      </span>
      {bar != null && (
        <span className="card-bar" aria-hidden>
          <i style={{ width: `${Math.max(0, Math.min(1, bar)) * 100}%` }} />
        </span>
      )}
      {children}
    </>
  );
  if (!onClick) {
    return (
      <div className={cls} style={base} role="img" aria-label={label}>
        {inner}
      </div>
    );
  }
  return (
    <button type="button" className={cls} style={base} onClick={onClick} disabled={disabled} aria-label={label} aria-pressed={m.selected ? true : undefined}>
      {inner}
    </button>
  );
}
