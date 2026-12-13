import type { PlayerViewPlayer } from '@shared/types';
import { useT } from '../useT';
import type { TableLayout } from './layout';
import type { SlotRender } from './Table';

/** Your cards (2 rows, more columns to the right) and the "You" block with score and bar. */
export function Hand({
  L,
  me,
  slot,
  boxed,
  threshold,
  added,
  eightHint,
}: {
  L: TableLayout;
  me: PlayerViewPlayer;
  slot: SlotRender;
  /** Outline the hand while it is your move. */
  boxed: boolean;
  threshold: number;
  /** Points the last round added, shown at showdown. */
  added: number | null;
  eightHint: boolean;
}) {
  const t = useT();
  const pct = Math.min(1, me.score / threshold);
  const B = L.hand.box;
  const chipRight = B.x + B.w + 6 + 60 <= L.W;
  return (
    <>
      <div className="you" style={{ left: L.you.x, top: L.you.y, width: L.you.w }}>
        <strong>{t('you.label')}</strong>
        <span className={me.score >= threshold * 0.8 ? 'warn' : ''}>{t('score.of', { n: me.score, max: threshold })}</span>
        <span className="you-bar" aria-hidden>
          <i className={pct >= 0.8 ? 'hot' : ''} style={{ width: `${pct * 100}%` }} />
        </span>
        {added !== null && !chipRight && <span className="hand-chip">+{added}</span>}
      </div>
      {boxed && <div className="hand-box" aria-hidden style={{ left: B.x, top: B.y, width: B.w, height: B.h }} />}
      {eightHint && (
        <div className="pile-label brass" style={{ left: B.x, top: B.y - 14, width: B.w }}>
          {t('hint.eight')}
        </div>
      )}
      <section aria-label={t('aria.yourCards')}>
        {me.slots.map((_, i) => {
          const r = L.hand.slots[i];
          return r ? slot(me.id, i, r.w, r.h, { position: 'absolute', left: r.x, top: r.y }) : null;
        })}
      </section>
      {added !== null && chipRight && (
        <span className="hand-chip" style={{ position: 'absolute', left: B.x + B.w + 4, top: B.y + B.h / 2 - 20 }}>
          +{added}
        </span>
      )}
    </>
  );
}
