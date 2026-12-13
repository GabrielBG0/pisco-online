import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

export const HOLD_MS = 800;

/**
 * A button that fires only after being held (pointer, Enter or Space). Releasing or leaving cancels.
 * A click that did not come from a hold (screen readers, switch access) calls `onFallback`, which
 * should ask for confirmation instead.
 */
export function HoldButton({
  onComplete,
  onFallback,
  onProgress,
  className,
  style,
  label,
  description,
  children,
}: {
  onComplete: () => void;
  onFallback: () => void;
  /** 0..1 while held, null when released. */
  onProgress: (p: number | null) => void;
  className?: string;
  style?: CSSProperties;
  label: string;
  description?: string;
  children: ReactNode;
}) {
  const start = useRef<number | null>(null);
  const raf = useRef(0);
  /** Set when a pointer or key press began, so the click that follows is not treated as a fallback. */
  const pressed = useRef(false);
  const cb = useRef({ onComplete, onProgress });
  cb.current = { onComplete, onProgress };

  const stop = () => {
    cancelAnimationFrame(raf.current);
    if (start.current !== null) {
      cb.current.onProgress(null);
      // The click that follows a release belongs to the hold; forget it shortly after.
      setTimeout(() => (pressed.current = false), 400);
    }
    start.current = null;
  };
  const begin = () => {
    if (start.current !== null) return;
    pressed.current = true;
    start.current = performance.now();
    const tick = () => {
      if (start.current === null) return;
      const p = (performance.now() - start.current) / HOLD_MS;
      if (p >= 1) {
        stop();
        cb.current.onComplete();
        return;
      }
      cb.current.onProgress(p);
      raf.current = requestAnimationFrame(tick);
    };
    cb.current.onProgress(0);
    raf.current = requestAnimationFrame(tick);
  };
  useEffect(() => stop, []);

  return (
    <button
      type="button"
      className={className}
      style={style}
      aria-label={label}
      aria-description={description}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        begin();
      }}
      onPointerMove={(e) => {
        // Touch pointers are captured by the button, so pointerleave never fires: check the position instead.
        if (start.current === null) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) stop();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onLostPointerCapture={stop}
      onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (!e.repeat) begin();
      }}
      onKeyUp={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        stop();
      }}
      onClick={() => {
        if (!pressed.current) onFallback();
      }}
    >
      {children}
    </button>
  );
}
