import { useState } from 'react';
import { authenticate, useStore } from '../store';
import { translate } from '../i18n';
import { useT } from '../useT';
import { Brand, TopBar } from '../components/Brand';

const PASSWORD_MIN = 10;

/** Session check while the server answers (A01). */
export function Checking() {
  const t = useT();
  return (
    <main className="screen-page checking">
      <Brand big />
      <p className="muted-line" role="status">
        {t('auth.checking')}
      </p>
      <span className="progress" aria-hidden>
        <i />
      </span>
    </main>
  );
}

/** Log in and create account (A02 to A04). */
export function Login() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const signup = useStore((s) => s.signup);
  const busy = useStore((s) => s.authBusy);
  const [mode, setMode] = useState<'login' | 'register'>(new URLSearchParams(location.search).has('invite') ? 'register' : 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState(new URLSearchParams(location.search).get('invite')?.toUpperCase() ?? '');
  const [error, setError] = useState<{ text: string; fields: boolean } | null>(null);
  const register = mode === 'register';
  const canRegister = signup !== 'closed';
  const needInvite = register && signup === 'invite';
  const pwShort = register && password.length < PASSWORD_MIN;
  const ready = username.trim().length >= 3 && password.length > 0 && !pwShort && (!needInvite || invite.trim().length > 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setError(null);
    const code = await authenticate(mode, username.trim(), password, invite);
    if (code) {
      const key = `err.${code}`;
      const text = translate(lang, key) === key ? translate(lang, 'err.generic') : translate(lang, key);
      setError({ text, fields: code === 'BAD_CREDENTIALS' });
    }
  };
  const switchMode = () => {
    setError(null);
    setMode(register ? 'login' : 'register');
  };
  const bad = error?.fields ? 'bad' : '';

  return (
    <main className="screen-page auth">
      {register ? <TopBar onBack={switchMode} backLabel={t('auth.toLogin')} /> : <TopBar />}
      {register ? (
        <div className="auth-head">
          <h1 className="page-title">{t('auth.register')}</h1>
          {needInvite && <p className="muted-line">{t('auth.inviteOnly')}</p>}
        </div>
      ) : (
        <div className="auth-head">
          <Brand />
          <p className="tagline">{t('app.tagline')}</p>
        </div>
      )}
      <form className="form" onSubmit={submit} noValidate>
        {needInvite && (
          <label className="field">
            <span className="field-label">{t('auth.invite')}</span>
            <input value={invite} maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => setInvite(e.target.value.toUpperCase())} />
          </label>
        )}
        <label className="field">
          <span className="field-label">{t('auth.username')}</span>
          <input className={bad} value={username} maxLength={16} autoComplete="username" autoCapitalize="none" spellCheck={false} onChange={(e) => setUsername(e.target.value)} aria-describedby={register ? 'user-hint' : undefined} />
          {register && (
            <span className="field-hint" id="user-hint">
              {t('auth.usernameHint')}
            </span>
          )}
        </label>
        <label className="field">
          <span className="field-label">{t('auth.password')}</span>
          <input
            className={bad}
            type="password"
            value={password}
            maxLength={128}
            autoComplete={register ? 'new-password' : 'current-password'}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby={register ? 'pw-hint' : undefined}
          />
          {register && <PasswordMeter n={password.length} />}
        </label>
        {error && (
          <p className="error-box" role="alert">
            {error.text}
          </p>
        )}
        <button className={`btn ${ready ? 'primary' : 'off'}`} type="submit" disabled={!ready || busy}>
          {register ? t('auth.register') : t('auth.login')}
        </button>
      </form>
      {canRegister && (
        <button className="link-btn" type="button" onClick={switchMode}>
          {register ? t('auth.toLogin') : t('auth.toRegister')}
        </button>
      )}
    </main>
  );
}

/** Three segments that fill toward 10 characters, then the count. */
function PasswordMeter({ n }: { n: number }) {
  const t = useT();
  const short = n < PASSWORD_MIN;
  const seg = (i: number) => Math.max(0, Math.min(1, (n - (i * PASSWORD_MIN) / 3) / (PASSWORD_MIN / 3)));
  return (
    <>
      <span className={`pw-meter ${short ? 'short' : 'ok'}`} aria-hidden>
        {[0, 1, 2].map((i) => (
          <i key={i}>
            <b style={{ width: `${seg(i) * 100}%` }} />
          </i>
        ))}
      </span>
      <span className={`field-hint ${short && n > 0 ? 'warn' : ''}`} id="pw-hint" aria-live="polite">
        {short ? t('auth.pwCount', { n, min: PASSWORD_MIN }) : t('auth.pwOk', { n })}
      </span>
    </>
  );
}
