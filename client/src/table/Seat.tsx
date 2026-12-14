import type { PlayerViewPlayer } from '@shared/types';
import { OfflineIcon } from '../components/Icons';
import { TAG_W, tagCenter, type SeatLayout } from './layout';
import type { TagKind } from './model';
import type { SlotRender } from './Table';

export interface SeatTagView {
  text: string;
  kind: TagKind | 'points' | 'pointsStop' | 'pointsBad';
}

/** One opponent: name and score, optional clock bar, cards, one tag. */
export function Seat({
  p,
  stageW,
  tagMax,
  name,
  score,
  scoreWarn,
  seat,
  active,
  offline,
  clock,
  tag,
  slot,
}: {
  p: PlayerViewPlayer;
  stageW: number;
  /** Narrower than usual when another seat's tag sits close beside it. */
  tagMax?: number;
  name: string;
  score: string;
  scoreWarn: boolean;
  seat: SeatLayout;
  active: boolean;
  offline: boolean;
  /** Turn clock 0..1 under the name, when known. */
  clock: number | null;
  tag: SeatTagView | null;
  slot: SlotRender;
}) {
  const cx = seat.box.x + seat.box.w / 2;
  // The name row may be wider than the cards; it shifts inward rather than leave the stage.
  const nameW = Math.min(Math.max(seat.box.w + 16, 96), stageW - 4);
  const nameLeft = Math.max(2, Math.min(stageW - 2 - nameW, cx - nameW / 2));
  // Same for the tag, whose width is estimated from its text (11px, bold).
  // In a crowded top row the tag uses smaller type so short words still fit; longer ones end in an ellipsis.
  const tight = tagMax !== undefined && tagMax < TAG_W;
  const tagW = tag ? Math.min(TAG_W, tagMax ?? TAG_W, Math.round(textWidth(tag.text, tight ? 6.4 : 6.6) + (tight ? 14 : 18))) : 0;
  const tagLeft = Math.max(2, Math.min(stageW - 2 - tagW, tagCenter(seat) - tagW / 2));
  const cardsBottom = seat.slots.length ? Math.max(...seat.slots.map((r) => r.y + r.h)) : seat.y + 26 + seat.card.h;
  return (
    <div className={`seat ${active ? 'active' : ''} ${offline ? 'offline' : ''}`}>
      {active && (
        <div
          className="seat-ring"
          aria-hidden
          style={{ left: seat.box.x - 6, top: seat.y - 4, width: seat.box.w + 12, height: cardsBottom - seat.y + 10 }}
        />
      )}
      <div className="seat-name" style={{ left: nameLeft, top: seat.y, width: nameW, justifyContent: nameLeft + nameW / 2 === cx ? 'center' : nameLeft <= 2 ? 'flex-start' : 'flex-end' }}>
        {offline && <OfflineIcon />}
        <strong>{name}</strong>
        <span className={scoreWarn ? 'warn' : ''}>{score}</span>
      </div>
      {clock !== null && (
        <div className="seat-clock" aria-hidden style={{ left: cx - 28, top: seat.y + 20, width: 56 }}>
          <i style={{ width: `${clock * 100}%` }} />
        </div>
      )}
      {p.slots.map((_, i) => {
        const r = seat.slots[i];
        return r ? slot(p.id, i, r.w, r.h, { position: 'absolute', left: r.x, top: r.y }) : null;
      })}
      {tag && (
        <div className="seat-tag-row" style={{ left: tagLeft, top: cardsBottom + 4, width: tagW }}>
          <span className={`seat-tag ${tag.kind} ${tight ? 'tight' : ''}`} title={tag.text}>{tag.text}</span>
        </div>
      )}
    </div>
  );
}

/** Rough width of a tag's text: Japanese and other full width characters take about 12.5px (tags are 12px in Japanese). */
function textWidth(text: string, latin: number): number {
  let w = 0;
  for (const ch of text) w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 12.5 : latin;
  return w;
}
