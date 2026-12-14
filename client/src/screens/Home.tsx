import { useState } from 'react';
import { createRoom, dismissToast, joinRoom, logout, savedName, useStore } from '../store';
import { useT } from '../useT';
import { Brand, SignedIn, TopBar } from '../components/Brand';
import { ChevronRight } from '../components/Icons';

/** Home (A05), joined from a link (A06) and join errors (A07). */
export function Home({ onInvites }: { onInvites: () => void }) {
  const t = useT();
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const [preset, setPreset] = useState(() => new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '');
  const [typedName, setName] = useState(savedName());
  const name = user ? user.username : typedName;
  const [code, setCode] = useState(preset);
  const ok = name.trim().length > 0;
  const canJoin = ok && code.length === 4;
  // Errors from joining (room not found, full, started, removed) show under the form, not over the header.
  const error = toast && toast.key.startsWith('err.') ? t(toast.key) : null;

  const create = () => {
    dismissToast();
    createRoom(name.trim());
  };
  const join = (c: string) => {
    dismissToast();
    joinRoom(c, name.trim());
  };
  const nameField = !user && (
    <label className="field">
      <span className="field-label">{t('home.name')}</span>
      <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
    </label>
  );

  if (preset) {
    return (
      <main className="screen-page home">
        <TopBar />
        <Brand />
        <p className="muted-line">{t('home.invitedTo')}</p>
        <p className="big-code" aria-label={`${t('home.code')} ${preset.split('').join(' ')}`}>
          {preset}
        </p>
        {user && <SignedIn name={user.username} />}
        {nameField}
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <button className={`btn ${ok ? 'primary' : 'off'}`} type="button" disabled={!ok} onClick={() => join(preset)}>
          {t('home.joinCode', { code: preset })}
        </button>
        <button
          className="link-btn"
          type="button"
          onClick={() => {
            history.replaceState(null, '', '/');
            dismissToast();
            setPreset('');
            setCode('');
          }}
        >
          {t('home.ownRoom')}
        </button>
      </main>
    );
  }

  return (
    <main className="screen-page home">
      <TopBar />
      <Brand />
      {user ? (
        <SignedIn name={user.username}>
          {' · '}
          <button className="link-btn inline" type="button" onClick={() => void logout()}>
            {t('auth.logout')}
          </button>
        </SignedIn>
      ) : (
        <p className="tagline">{t('app.tagline')}</p>
      )}
      {nameField}
      <button className={`btn ${ok ? 'primary' : 'off'}`} type="button" disabled={!ok} onClick={create}>
        {t('home.create')}
      </button>
      <div className="or-line">
        <span>{t('home.orJoin')}</span>
      </div>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (canJoin) join(code);
        }}
      >
        <label className="field">
          <span className="field-label">{t('home.code')}</span>
          <input
            className="code-input"
            value={code}
            maxLength={4}
            placeholder="ABCD"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          />
        </label>
        <button className={`btn ${canJoin ? 'secondary' : 'off'}`} type="submit" disabled={!canJoin}>
          {t('home.join')}
        </button>
      </form>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {user?.isAdmin && (
        <button type="button" className="nav-row bottom" onClick={onInvites}>
          <span>
            <strong>{t('admin.manage')}</strong>
            <small>{t('home.adminOnly')}</small>
          </span>
          <ChevronRight />
        </button>
      )}
    </main>
  );
}
