import { useState } from 'react';
import { kick, leaveRoom, startGame, useStore } from '../store';
import { useT } from '../useT';
import { TopBar } from '../components/Brand';
import { ChevronRight, CopyIcon, CrownIcon, ShareIcon, XIcon } from '../components/Icons';
import { MIN_PLAYERS } from '@shared/constants';
import { RulesSheet, rulesSummary } from './RulesSheet';

/** Waiting room (L01 to L04). */
export function Lobby() {
  const t = useT();
  const s = useStore((x) => x);
  const isHost = s.hostId === s.playerId;
  const host = s.players.find((p) => p.id === s.hostId);
  const link = `${location.origin}/?room=${s.code}`;
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const [rules, setRules] = useState(false);
  const enough = s.players.length >= MIN_PLAYERS;

  const flash = (what: 'link' | 'code') => {
    setCopied(what);
    setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500);
  };
  const copy = async (text: string, what: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      flash(what);
    } catch {
      /* clipboard blocked: the code is on screen */
    }
  };
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Pisco', text: t('lobby.shareText', { code: s.code ?? '' }), url: link });
      else await copy(link, 'link');
    } catch {
      /* cancelled */
    }
  };

  return (
    <main className="screen-page lobby">
      <TopBar onBack={leaveRoom} backLabel={t('lobby.leave')} />
      <p className="muted-line small">{t('home.code')}</p>
      <p className="big-code" aria-label={`${t('home.code')} ${(s.code ?? '').split('').join(' ')}`}>
        {s.code}
      </p>
      <div className="two-btns">
        <button type="button" className="btn light" onClick={() => void share()}>
          <ShareIcon />
          {copied === 'link' ? t('lobby.copied') : t('lobby.share')}
        </button>
        <button type="button" className="btn secondary" onClick={() => void copy(s.code ?? '', 'code')}>
          <CopyIcon />
          {copied === 'code' ? t('lobby.codeCopied') : t('lobby.copyCode')}
        </button>
      </div>
      <div className="list-head">
        <h2>{t('lobby.players')}</h2>
        <span>{t('lobby.count', { n: s.players.length, max: s.settings.maxPlayers })}</span>
      </div>
      <div className="lobby-scroll">
        <ul className="players">
          {s.players.map((p) => (
            <li key={p.id} className={p.connected ? '' : 'off'}>
              <span className={`avatar ${p.id === s.hostId ? 'host' : ''}`} aria-hidden>
                {p.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="pname">{p.name}</span>
              {!p.connected && <em className="pnote">{t('lobby.offline')}</em>}
              {p.id === s.hostId ? (
                <em className="host-mark">
                  <CrownIcon />
                  {t('lobby.host')}
                </em>
              ) : (
                isHost && (
                  <button type="button" className="btn-icon plain" aria-label={t('lobby.kickName', { name: p.name })} onClick={() => kick(p.id)}>
                    <XIcon />
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
        {!enough && <p className="muted-line">{t('lobby.alone')}</p>}
      </div>
      <button type="button" className="nav-row outline" onClick={() => setRules(true)}>
        <span>
          <strong>{t('lobby.rules')}</strong>
          <small>{rulesSummary(s.settings, t)}</small>
        </span>
        <ChevronRight />
      </button>
      {isHost ? (
        enough ? (
          <>
            <button type="button" className="btn primary" onClick={startGame}>
              {t('lobby.startN', { n: s.players.length })}
            </button>
            <p className="small-note">{t('lobby.seatOrder')}</p>
          </>
        ) : (
          <button type="button" className="btn off" disabled>
            {t('lobby.needTwo')}
          </button>
        )
      ) : (
        <button type="button" className="btn off" disabled>
          {t('lobby.waitFor', { name: host?.name ?? '' })}
        </button>
      )}
      {rules && <RulesSheet settings={s.settings} editable={isHost} onClose={() => setRules(false)} />}
    </main>
  );
}
