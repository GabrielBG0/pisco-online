import { useEffect, useState } from 'react';
import { connect, createRoom, joinRoom, kick, leaveRoom, savedName, setSettings, startGame, useStore, setLang } from './store';
import { useT } from './useT';
import { Table } from './Table';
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
  const toastMsg = useStore((s) => s.toast);
  const t = useT();
  return (
    <div className="app">
      {status !== 'open' && (
        <div className="banner net" role="status">
          {status === 'connecting' ? t('net.connecting') : t('net.reconnecting')}
        </div>
      )}
      {toastMsg && <div className="toast" role="alert">{toastMsg}</div>}
      {!code ? <Home /> : started && view ? <Table /> : <Lobby />}
    </div>
  );
}

function LangButton() {
  const lang = useStore((s) => s.lang);
  const t = useT();
  return (
    <button className="icon-btn" onClick={() => setLang(lang === 'en' ? 'pt-BR' : 'en')} aria-label="Language">
      {t('lang.switch')}
    </button>
  );
}

function Home() {
  const t = useT();
  const preset = new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '';
  const [name, setName] = useState(savedName());
  const [code, setCode] = useState(preset);
  const ok = name.trim().length > 0;
  return (
    <main className="home">
      <div className="home-top"><LangButton /></div>
      <h1>{t('app.title')}</h1>
      <p className="tag">{t('app.tagline')}</p>
      <label className="field">
        {t('home.name')}
        <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
      </label>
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
        <button className="btn ghost" onClick={() => { history.replaceState(null, '', '/'); location.reload(); }}>
          {t('home.create')}
        </button>
      )}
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
      <button className="btn ghost" onClick={leaveRoom}>{t('lobby.leave')}</button>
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
      <NumField label={t('set.jumpWindowMs')} value={settings.jumpWindowMs} min={LIMITS.jumpWindowMs[0]} max={LIMITS.jumpWindowMs[1]} onChange={(n) => setSettings({ jumpWindowMs: n ?? 2000 })} />
      <NumField label={t('set.giveSeconds')} value={settings.giveSeconds} min={LIMITS.giveSeconds[0]} max={LIMITS.giveSeconds[1]} onChange={(n) => setSettings({ giveSeconds: n ?? 10 })} />
      <NumField label={t('set.turnTimeout')} off value={settings.turnTimeoutSeconds} min={LIMITS.turnTimeoutSeconds[0]} max={LIMITS.turnTimeoutSeconds[1]} onChange={(n) => setSettings({ turnTimeoutSeconds: n })} />
      <NumField label={t('set.maxPlayers')} value={settings.maxPlayers} min={LIMITS.maxPlayers[0]} max={LIMITS.maxPlayers[1]} onChange={(n) => setSettings({ maxPlayers: n ?? 6 })} />
    </section>
  );
}
