import { dismissToast, useStore } from '../store';
import { useT } from '../useT';
import { cardLabel } from './Card';

/** The current message. On the table it covers the header; elsewhere it sits at the top of the screen. */
export function Toast({ inStage }: { inStage?: boolean }) {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const players = useStore((s) => s.players);
  const me = useStore((s) => s.playerId);
  if (!toast) return null;
  const nameOf = (id: string | number | undefined) =>
    id === me ? t('you.label') : players.find((p) => p.id === id)?.name ?? String(id ?? '?');
  const params: Record<string, string | number> = { ...toast.params };
  for (const k of ['a', 'b'] as const) if (k in params) params[k] = nameOf(params[k]);
  if (toast.card) params.card = cardLabel(toast.card);
  return (
    <div className={`toast ${toast.kind} ${inStage ? 'in-stage' : ''}`} role={toast.kind === 'cost' ? 'alert' : 'status'} onClick={dismissToast} key={toast.id}>
      {t(toast.key, params)}
    </div>
  );
}
