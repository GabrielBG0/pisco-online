/** Optional haptics and sound. Sound is off by default and toggled in the header. */
import { getState } from './store';

let ctx: AudioContext | null = null;

function beep(freq: number, ms: number, delay = 0) {
  try {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    const t = ctx.currentTime + delay;
    o.start(t);
    o.stop(t + ms / 1000);
  } catch {
    /* audio not available */
  }
}

export function feedback(kind: 'turn' | 'jumpOk' | 'jumpBad' | 'tick') {
  const vib = (p: number | number[]) => {
    try {
      navigator.vibrate?.(p);
    } catch {
      /* unsupported */
    }
  };
  if (kind === 'turn') vib(60);
  if (kind === 'jumpOk') vib(40);
  if (kind === 'jumpBad') vib([100, 50, 100]);
  if (!getState().sound) return;
  if (kind === 'turn') beep(660, 120);
  if (kind === 'jumpOk') {
    beep(520, 90);
    beep(780, 120, 0.1);
  }
  if (kind === 'jumpBad') beep(160, 260);
  if (kind === 'tick') beep(440, 50);
}
