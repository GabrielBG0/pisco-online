import { useEffect, useState } from 'react';
import { authenticate, connect, createInvite, createRoom, joinRoom, kick, leaveRoom, listInvites, logout, revokeInvite, savedName, setSettings, startGame, useStore, type InviteInfo } from './store';
import { translate } from './i18n';
import { useT } from './useT';
import { Table } from './table/Table';
import { LanguageSheet } from './table/Sheets';
import { Toast } from './components/Toast';
import { GlobeIcon } from './components/Icons';
import { LIMITS } from '@shared/constants';
import type { Settings } from '@shared/types';

export function App() {
  useEffect(() => {
    connect();
  }, []);
  const code = useStore((s) => s.code);
  const started = useStore((s) => s.started);
  const view = useStore((s) => s.view);
  const status = useStore((s) => s.status);
  const authRequired = useStore((s) => s.authRequired);
  const user = useStore((s) => s.user);
  const t = useT();
  if (authRequired === null) {
    return <div className="app"><main className="home"><p className="tag">{t('auth.checking')}</p></main></div>;
  }
  if (authRequired && !user) {
    return (
      <div className="app">
        <Toast />
        <Login />
      </div>
    );
  }
  return (
    <div className="app">
      {status !== 'open' && (
        <div className="banner-net" role="status">
          {status === 'connecting' ? t('net.connecting') : t('net.reconnecting')}
        </div>
      )}
      {!(code && started && view) && <Toast />}
      {!code ? <Home /> : started && view ? <Table /> : <Lobby />}
    </div>
  );
}

function LangButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-icon quiet" onClick={() => setOpen(true)} aria-label={t('menu.language')}>
        <GlobeIcon />
      </button>
      {open && <LanguageSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function Login() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const signup = useStore((s) => s.signup);
  const busy = useStore((s) => s.authBusy);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');
  const canRegister = signup !== 'closed';
  const ready = username.length >= 3 && password.length > 0 && (mode === 'login' || signup !== 'invite' || invite.trim().length > 0);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setError('');
    const code = await authenticate(mode, username.trim(), password, invite);
    if (code) {
      const key = `err.${code}`;
      setError(translate(lang, key) === key ? translate(lang, 'err.generic') : translate(lang, key));
    }
  };
  return (
    <main className="home">
      <div className="home-top"><LangButton /></div>
      <h1>{t('app.title')}</h1>
      <p className="tag">{t('app.tagline')}</p>
      <form className="auth-form" onSubmit={submit}>
        <label className="field">
          {t('auth.username')}
          <input value={username} maxLength={16} autoComplete="username" autoCapitalize="none" spellCheck={false} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field">
          {t('auth.password')}
          <input
            type="password"
            value={password}
            maxLength={128}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {mode === 'register' && <p className="hint">{t('auth.passwordHint')}</p>}
        {mode === 'register' && signup === 'invite' && (
          <label className="field">
            {t('auth.invite')}
            <input value={invite} maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => setInvite(e.target.value.toUpperCase())} />
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn primary" type="submit" disabled={!ready || busy}>
          {mode === 'login' ? t('auth.login') : t('auth.register')}
        </button>
      </form>
      {canRegister && (
        <button className="btn secondary" type="button" onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login'); }}>
          {mode === 'login' ? t('auth.toRegister') : t('auth.toLogin')}
        </button>
      )}
    </main>
  );
}

function AdminPanel() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const [invite, setInvite] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [invites, setInvites] = useState<InviteInfo[] | null>(null);
  const showError = (code: string) => {
    const key = `err.${code}`;
    setError(translate(lang, key) === key ? translate(lang, 'err.generic') : translate(lang, key));
  };
  const refresh = async () => {
    const r = await listInvites();
    if (r.invites) setInvites(r.invites);
    else showError(r.error ?? 'generic');
  };
  const toggle = () => {
    setOpen(!open);
    setError('');
    if (!open) void refresh();
  };
  const revoke = async (inv: InviteInfo) => {
    if (!window.confirm(t('admin.confirmRevoke', { code: label(inv) }))) return;
    setError('');
    const code = await revokeInvite(inv.id);
    if (code) showError(code);
    else if (invite.startsWith(inv.hint) && inv.hint) setInvite('');
    await refresh();
  };
  const label = (inv: InviteInfo) => inv.code ?? (inv.hint ? `${inv.hint}-****-****` : `#${inv.id}`);
  const copyFromList = async (inv: InviteInfo) => {
    if (!inv.code) return;
    try {
      await navigator.clipboard.writeText(inv.code);
      setCopiedId(inv.id);
    } catch {
      /* clipboard blocked: the code is shown in the list to copy by hand */
    }
  };
  const create = async () => {
    setBusy(true);
    setError('');
    setCopied(false);
    const r = await createInvite();
    setBusy(false);
    if (!r.invite) return showError(r.error ?? 'generic');
    setInvite(r.invite);
    if (open) await refresh();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
    } catch {
      /* clipboard blocked: the code stays visible to copy by hand */
    }
  };
  return (
    <section className="admin">
      {invite && (
        <>
          <code className="invite-code">{invite}</code>
          <button className="btn" type="button" onClick={copy}>{copied ? t('admin.copied') : t('admin.copy')}</button>
          <p className="hint">{t('admin.inviteHint')}</p>
        </>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="btn secondary" type="button" disabled={busy} onClick={create}>{t('admin.createInvite')}</button>
      <button className="btn secondary" type="button" aria-expanded={open} onClick={toggle}>{open ? t('admin.hide') : t('admin.manage')}</button>
      {open && invites && (invites.length === 0 ? (
        <p className="hint">{t('admin.none')}</p>
      ) : (
        <ul className="invite-list">
          {invites.map((inv) => (
            <li key={inv.id} className={inv.status}>
              <div>
                <code>{label(inv)}</code>
                <strong>{inv.status === 'used' ? t('admin.used', { name: inv.usedBy ?? '?' }) : inv.status === 'revoked' ? t('admin.revoked') : t('admin.available')}</strong>
                <small>{t('admin.createdOn', { date: new Date(inv.createdAt).toLocaleDateString(lang) })}</small>
              </div>
              {inv.status === 'available' && (
                <span className="invite-actions">
                  {inv.code && (
                    <button className="mini-btn" type="button" onClick={() => void copyFromList(inv)}>
                      {copiedId === inv.id ? t('admin.copiedShort') : t('btn.copy')}
                    </button>
                  )}
                  <button className="mini-btn" type="button" onClick={() => void revoke(inv)}>{t('admin.revoke')}</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

function Home() {
  const t = useT();
  const user = useStore((s) => s.user);
  const preset = new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '';
  const [typedName, setName] = useState(savedName());
  const name = user ? user.username : typedName;
  const [code, setCode] = useState(preset);
  const ok = name.trim().length > 0;
  return (
    <main className="home">
      <div className="home-top"><LangButton /></div>
      <h1>{t('app.title')}</h1>
      <p className="tag">{t('app.tagline')}</p>
      {user ? (
        <p className="signed-in">
          {t('auth.signedInAs', { name: user.username })}{' '}
          <button className="link-btn" type="button" onClick={() => void logout()}>{t('auth.logout')}</button>
        </p>
      ) : (
        <label className="field">
          {t('home.name')}
          <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
        </label>
      )}
      {!preset && (
        <>
          <button className="btn primary" disabled={!ok} onClick={() => createRoom(name.trim())}>
            {t('home.create')}
          </button>
          <div className="or">{t('home.or')}</div>
        </>
      )}
      <label className="field">
        {t('home.code')}
        <input
          className="code-input"
          value={code}
          maxLength={4}
          autoCapitalize="characters"
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
        />
      </label>
      <button className={`btn ${preset ? 'primary' : ''}`} disabled={!ok || code.length !== 4} onClick={() => joinRoom(code, name.trim())}>
        {t('home.join')}
      </button>
      {preset && (
        <button className="btn secondary" onClick={() => { history.replaceState(null, '', '/'); location.reload(); }}>
          {t('home.create')}
        </button>
      )}
      {user?.isAdmin && <AdminPanel />}
    </main>
  );
}

function Lobby() {
  const t = useT();
  const s = useStore((x) => x);
  const isHost = s.hostId === s.playerId;
  const link = `${location.origin}/?room=${s.code}`;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Pisco', url: link });
      else {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      /* cancelled */
    }
  };
  return (
    <main className="lobby">
      <div className="home-top">
        <LangButton />
      </div>
      <div className="room-code" aria-label={t('lobby.title')}>{s.code}</div>
      <button className="btn" onClick={share}>{copied ? t('lobby.copied') : t('lobby.share')}</button>
      <h2>{t('lobby.players')} ({s.players.length}/{s.settings.maxPlayers})</h2>
      <ul className="plist">
        {s.players.map((p) => (
          <li key={p.id} className={p.connected ? '' : 'off'}>
            <span>{p.name}</span>
            {p.id === s.hostId && <em>{t('lobby.host')}</em>}
            {!p.connected && <em>{t('lobby.offline')}</em>}
            {isHost && p.id !== s.playerId && (
              <button className="mini-btn" onClick={() => kick(p.id)}>{t('lobby.kick')}</button>
            )}
          </li>
        ))}
      </ul>
      {isHost ? <SettingsForm settings={s.settings} /> : <p className="hint">{t('lobby.waitHost')}</p>}
      {isHost && (
        <button className="btn primary" disabled={s.players.length < 2} onClick={startGame}>
          {s.players.length < 2 ? t('lobby.needTwo') : t('lobby.start')}
        </button>
      )}
      <button className="btn secondary" onClick={leaveRoom}>{t('lobby.leave')}</button>
    </main>
  );
}

function NumField({ label, value, min, max, off, onChange }: { label: string; value: number | null; min: number; max: number; off?: boolean; onChange: (n: number | null) => void }) {
  // Uncontrolled while typing, committed (and clamped) on blur so multi digit numbers can be typed.
  return (
    <label className="field row">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        key={String(value)}
        defaultValue={value ?? 0}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (!Number.isFinite(n)) return;
          onChange(off && n === 0 ? null : Math.max(min, Math.min(max, Math.round(n))));
        }}
      />
    </label>
  );
}

function SettingsForm({ settings }: { settings: Settings }) {
  const t = useT();
  return (
    <section className="settings">
      <h2>{t('set.title')}</h2>
      <NumField label={t('set.loseThreshold')} value={settings.loseThreshold} min={LIMITS.loseThreshold[0]} max={LIMITS.loseThreshold[1]} onChange={(n) => setSettings({ loseThreshold: n ?? 60 })} />
      <label className="field row check">
        <span>{t('set.continueAfterLoss')}</span>
        <input type="checkbox" checked={settings.continueAfterLoss} onChange={(e) => setSettings({ continueAfterLoss: e.target.checked })} />
      </label>
      <NumField label={t('set.maxRounds')} off value={settings.maxRounds} min={LIMITS.maxRounds[0]} max={LIMITS.maxRounds[1]} onChange={(n) => setSettings({ maxRounds: n })} />
      <NumField label={t('set.peekSeconds')} value={settings.peekSeconds} min={LIMITS.peekSeconds[0]} max={LIMITS.peekSeconds[1]} onChange={(n) => setSettings({ peekSeconds: n ?? 5 })} />
      <NumField label={t('set.finalJumpSeconds')} value={settings.finalJumpSeconds} min={LIMITS.finalJumpSeconds[0]} max={LIMITS.finalJumpSeconds[1]} onChange={(n) => setSettings({ finalJumpSeconds: n ?? 5 })} />
      <NumField label={t('set.giveSeconds')} value={settings.giveSeconds} min={LIMITS.giveSeconds[0]} max={LIMITS.giveSeconds[1]} onChange={(n) => setSettings({ giveSeconds: n ?? 10 })} />
      <NumField label={t('set.turnTimeout')} off value={settings.turnTimeoutSeconds} min={LIMITS.turnTimeoutSeconds[0]} max={LIMITS.turnTimeoutSeconds[1]} onChange={(n) => setSettings({ turnTimeoutSeconds: n })} />
      <NumField label={t('set.maxPlayers')} value={settings.maxPlayers} min={LIMITS.maxPlayers[0]} max={LIMITS.maxPlayers[1]} onChange={(n) => setSettings({ maxPlayers: n ?? 6 })} />
    </section>
  );
}
