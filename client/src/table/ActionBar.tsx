import { HoldButton } from '../components/HoldButton';
import { useT } from '../useT';
import type { Rect } from './layout';

export interface BarButton {
  kind: 'primary' | 'light' | 'secondary' | 'jump' | 'danger' | 'off' | 'stop';
  label: string;
  /** Small second line (Stop: "hold"). */
  sub?: string;
  /** Fixed width in stage pixels; others share the rest. */
  width?: number;
  disabled?: boolean;
  onClick?: () => void;
}

/** The bottom row of buttons. Jump, when present, is last and so always at the right edge. */
export function ActionBar({
  rect,
  buttons,
  stopHold,
  holding,
}: {
  rect: Rect;
  buttons: BarButton[];
  stopHold: { onComplete: () => void; onFallback: () => void; onProgress: (p: number | null) => void };
  holding: boolean;
}) {
  const t = useT();
  return (
    <nav className="action-bar" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
      {buttons.map((b, i) => {
        const style = { height: rect.h, flex: b.width ? `0 0 ${b.width}px` : '1 1 0' };
        if (b.kind === 'stop') {
          return (
            <HoldButton key={i} className={`btn stop ${holding ? 'holding' : ''}`} style={style} label={t('aria.holdStop')} {...stopHold}>
              <span className="btn-main">{b.label}</span>
              {b.sub && <span className="btn-sub">{b.sub}</span>}
            </HoldButton>
          );
        }
        const off = b.kind === 'off' || b.disabled;
        return (
          <button key={i} type="button" className={`btn ${b.kind === 'off' ? 'off' : b.kind}`} style={style} disabled={off} onClick={b.onClick}>
            <span className="btn-main">{b.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
