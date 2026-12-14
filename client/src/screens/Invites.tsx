import { useEffect, useState } from 'react';
import { createInvite, listInvites, revokeInvite, useStore, type InviteInfo } from '../store';
import { translate } from '../i18n';
import { useT } from '../useT';
import { TopBar } from '../components/Brand';
import { Dialog } from '../components/Overlay';
import { CopyIcon, PlusIcon, ShareIcon } from '../components/Icons';

type Filter = 'all' | InviteInfo['status'];
const FILTERS: { f: Filter; key: string }[] = [
  { f: 'all', key: 'inv.all' },
  { f: 'available', key: 'inv.available' },
  { f: 'used', key: 'inv.used' },
  { f: 'revoked', key: 'inv.revoked' },
];

/** Invite codes for admins (M01 to M04). */
export function Invites({ onBack }: { onBack: () => void }) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const [invites, setInvites] = useState<InviteInfo[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [copied, setCopied] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<InviteInfo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const showError = (code: string) => {
    const key = `err.${code}`;
    setError(translate(lang, key) === key ? translate(lang, 'err.generic') : translate(lang, key));
  };
  const refresh = async () => {
    const r = await listInvites();
    if (r.invites) setInvites(r.invites);
    else showError(r.error ?? 'generic');
  };
  useEffect(() => {
    void refresh();
  }, []);

  const create = async () => {
    setBusy(true);
    setError('');
    const r = await createInvite();
    setBusy(false);
    if (!r.invite) return showError(r.error ?? 'generic');
    setFresh(r.invite);
    await refresh();
  };
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      setTimeout(() => setCopied((c) => (c === code ? null : c)), 1500);
    } catch {
      /* clipboard blocked: the code stays on screen to copy by hand */
    }
  };
  const share = async (code: string) => {
    const text = t('inv.shareText', { code });
    try {
      if (navigator.share) await navigator.share({ title: 'Pisco', text });
      else await copy(code);
    } catch {
      /* cancelled */
    }
  };
  const revoke = async (inv: InviteInfo) => {
    setRevoking(null);
    setError('');
    const code = await revokeInvite(inv.id);
    if (code) showError(code);
    if (inv.code && inv.code === fresh) setFresh(null);
    await refresh();
  };

  const label = (inv: InviteInfo) => inv.code ?? (inv.hint ? `${inv.hint}-····-····` : `#${inv.id}`);
  const date = (ms: number) => new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
  const count = (f: Filter) => (invites ?? []).filter((i) => f === 'all' || i.status === f).length;
  const shown = (invites ?? []).filter((i) => filter === 'all' || i.status === filter);

  return (
    <main className="screen-page invites">
      <TopBar onBack={onBack} title={t('inv.title')} lang={false} />
      {fresh ? (
        <section className="new-invite" aria-live="polite">
          <p className="ni-label">{t('inv.newCode')}</p>
          <p className="ni-code">{fresh}</p>
          <p className="ni-hint">{t('inv.newHint')}</p>
          <div className="ni-actions">
            <button type="button" className="btn ink" onClick={() => void copy(fresh)}>
              <CopyIcon />
              {copied === fresh ? t('admin.copiedShort') : t('btn.copy')}
            </button>
            <button type="button" className="btn secondary dark" onClick={() => void share(fresh)}>
              <ShareIcon />
              {t('btn.share')}
            </button>
          </div>
        </section>
      ) : (
        <>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void create()}>
            <PlusIcon />
            {t('admin.createInvite')}
          </button>
          <p className="small-note">{t('admin.inviteHint')}</p>
        </>
      )}
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {invites && invites.length === 0 && (
        <div className="empty-state">
          <h2>{t('admin.none')}</h2>
          <p>{t('inv.emptyBody')}</p>
        </div>
      )}
      {invites && invites.length > 0 && (
        <>
          <div className="chips" role="group" aria-label={t('inv.filter')}>
            {FILTERS.map(({ f, key }) => (
              <button key={f} type="button" className={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {t(key, { n: count(f) })}
              </button>
            ))}
          </div>
          <ul className="invite-rows">
            {shown.map((inv) => (
              <li key={inv.id} className={inv.status}>
                <div className="ir-main">
                  <code>{label(inv)}</code>
                  <small>
                    {inv.status === 'used' ? (
                      t('inv.usedOn', { name: inv.usedBy ?? '?', date: date(inv.usedAt ?? inv.createdAt) })
                    ) : inv.status === 'revoked' ? (
                      t('inv.revokedOn', { date: date(inv.createdAt) })
                    ) : (
                      <span className="ok-text">{t('inv.availableOn', { date: date(inv.createdAt) })}</span>
                    )}
                  </small>
                </div>
                {inv.status === 'available' && (
                  <span className="ir-actions">
                    {inv.code && (
                      <button type="button" className="mini-btn" aria-label={t('inv.copyCode', { code: inv.code })} onClick={() => void copy(inv.code!)}>
                        {copied === inv.code ? t('admin.copiedShort') : t('btn.copy')}
                      </button>
                    )}
                    <button type="button" className="mini-btn danger" aria-label={t('inv.revokeCode', { code: label(inv) })} onClick={() => setRevoking(inv)}>
                      {t('admin.revoke')}
                    </button>
                  </span>
                )}
              </li>
            ))}
            {shown.length === 0 && <li className="none">{t('inv.noneHere')}</li>}
          </ul>
        </>
      )}
      {revoking && (
        <Dialog
          title={t('confirm.revokeTitle')}
          body={t('confirm.revokeBody', { code: label(revoking) })}
          confirm={t('confirm.revokeYes')}
          cancel={t('confirm.keepIt')}
          onConfirm={() => void revoke(revoking)}
          onClose={() => setRevoking(null)}
        />
      )}
    </main>
  );
}
