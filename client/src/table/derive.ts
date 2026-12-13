/**
 * Feedback derived on the client from two consecutive views: which slots changed and which
 * log entries deserve a message for this player. Pure functions, no I/O.
 */
import type { LogEntry, PlayerView } from '@shared/types';

export type ToastKind = 'about' | 'cost' | 'neutral';
export interface ToastMsg {
  kind: ToastKind;
  /** i18n key. */
  key: string;
  params?: Record<string, string | number>;
  /** Card shown in the message, rendered on the client. */
  card?: LogEntry['card'];
}

export const slotKey = (playerId: string, slot: number) => `${playerId}:${slot}`;

/**
 * Slots whose version changed between two views of the same round. A new index counts as changed.
 * @returns Keys "playerId:slot".
 */
export function changedSlots(prev: PlayerView | null, next: PlayerView): string[] {
  if (!prev || prev.round !== next.round) return [];
  const out: string[] = [];
  for (const p of next.players) {
    const old = prev.players.find((x) => x.id === p.id);
    if (!old) continue;
    p.slots.forEach((s, i) => {
      const o = old.slots[i];
      if (!o || o.version !== s.version) out.push(slotKey(p.id, i));
    });
  }
  return out;
}

/** Log entries newer than `seenSeq`. */
export const newEntries = (log: LogEntry[], seenSeq: number) => log.filter((e) => e.seq > seenSeq);

/**
 * Messages about this player's cards, from the new log entries.
 * @param entries New log entries, oldest first.
 * @param me This player's id.
 * @param changed Changed slot keys from `changedSlots`, used to name positions.
 */
export function toastsFor(entries: LogEntry[], me: string, changed: string[]): ToastMsg[] {
  const out: ToastMsg[] = [];
  const mine = changed.filter((k) => k.startsWith(`${me}:`)).map((k) => Number(k.slice(me.length + 1)));
  const of = (pid: string) => changed.filter((k) => k.startsWith(`${pid}:`)).map((k) => Number(k.slice(pid.length + 1)));
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    switch (e.code) {
      case 'looked': {
        if (e.b !== me || e.a === me) break;
        // A King looks at two cards and logs two entries: merge them.
        const next = entries[i + 1];
        if (next && next.code === 'looked' && next.a === e.a && next.b === me) {
          out.push({ kind: 'about', key: 'toast.peekedTwo', params: { a: e.a! } });
          i++;
        } else out.push({ kind: 'about', key: 'toast.peekedOne', params: { a: e.a! } });
        break;
      }
      case 'powerSwapped': {
        if (e.a === me || (e.b !== me && e.c !== me)) break;
        const other = e.b === me ? e.c! : e.b!;
        const n = mine[0];
        const m = of(other)[0];
        if (n === undefined || m === undefined) out.push({ kind: 'about', key: 'toast.swappedSome', params: { a: e.a! } });
        else if (other === e.a) out.push({ kind: 'about', key: 'toast.swappedTheirs', params: { a: e.a!, n: n + 1, m: m + 1 } });
        else out.push({ kind: 'about', key: 'toast.swappedYours', params: { a: e.a!, b: other, n: n + 1, m: m + 1 } });
        break;
      }
      case 'powerSwappedSame': {
        if (e.a === me || e.b !== me) break;
        if (mine.length >= 2) out.push({ kind: 'about', key: 'toast.swappedOwn', params: { a: e.a!, n: mine[0]! + 1, m: mine[1]! + 1 } });
        else out.push({ kind: 'about', key: 'toast.swappedSome', params: { a: e.a! } });
        break;
      }
      case 'jumpOk': {
        if (e.b !== me || e.a === me) break;
        const n = mine[0];
        out.push(
          n === undefined
            ? { kind: 'about', key: 'toast.matchedSome', params: { a: e.a! }, card: e.card }
            : { kind: 'about', key: 'toast.matched', params: { a: e.a!, n: n + 1 }, card: e.card },
        );
        break;
      }
      case 'jumpWrong':
        if (e.a === me) out.push({ kind: 'cost', key: 'toast.wrongJump' });
        break;
      case 'timedOut':
        if (e.a === me) out.push({ kind: 'cost', key: 'toast.timedOut' });
        break;
    }
  }
  return out;
}

/** Which log codes mean a slot changed because of a swap (for the "swapped" seat tag). */
export const SWAP_CODES = new Set(['took', 'swapped', 'powerSwapped', 'powerSwappedSame']);
