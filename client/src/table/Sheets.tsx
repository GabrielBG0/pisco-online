import type { ReactNode } from 'react';
import { Sheet } from '../components/Overlay';
import { CheckIcon, ChevronLeft, ChevronRight, GlobeIcon, HelpIcon, ScoresIcon, SoundIcon, XIcon } from '../components/Icons';
import { hostCmd, setLang, setSound, useStore } from '../store';
import { useT } from '../useT';
import type { Lang } from '../i18n';
import { jumpPhase } from './model';

function Row({ icon, label, value, onClick, danger }: { icon: ReactNode; label: string; value?: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" className={`sheet-row ${danger ? 'danger-text' : ''}`} onClick={onClick}>
      <span className="row-icon">{icon}</span>
      <span className="row-label">{label}</span>
      {value && <span className="row-value">{value}</span>}
    </button>
  );
}

export const LANGS: { lang: Lang; key: string }[] = [
  { lang: 'en', key: 'lang.en' },
  { lang: 'pt-BR', key: 'lang.pt' },
  { lang: 'ja', key: 'lang.ja' },
];

/** Game menu. Host actions first, then scores, sound, language, leave. */
export function MenuSheet({
  onClose,
  onScores,
  onHelp,
  onLanguage,
  onEnd,
  onLeave,
}: {
  onClose: () => void;
  onScores: () => void;
  onHelp: () => void;
  onLanguage: () => void;
  onEnd: () => void;
  onLeave: () => void;
}) {
  const t = useT();
  const s = useStore((x) => x);
  const view = s.view;
  const isHost = s.hostId === s.playerId;
  const activeName = view ? s.players.find((p) => p.id === view.activeId)?.name ?? '' : '';
  const langName = t(LANGS.find((l) => l.lang === s.lang)?.key ?? 'lang.en');
  return (
    <Sheet title={t('menu.title')} onClose={onClose}>
      {isHost && view && (
        <>
          {jumpPhase(view) && (
            <Row
              icon={<ChevronRight />}
              label={t('hdr.skipTurn')}
              value={view.phase === 'LAST_CALL' ? t('cap.lastCall') : activeName}
              onClick={() => {
                hostCmd('skipTurn');
                onClose();
              }}
            />
          )}
          {view.phase !== 'GAME_END' && <Row icon={<XIcon />} label={t('hdr.endGame')} onClick={onEnd} />}
          <hr />
        </>
      )}
      <Row icon={<ScoresIcon />} label={t('hdr.scores')} onClick={onScores} />
      <Row icon={<HelpIcon />} label={t('menu.help')} onClick={onHelp} />
      <Row icon={<SoundIcon />} label={t('hdr.sound')} value={s.sound ? t('menu.on') : t('menu.off')} onClick={() => setSound(!s.sound)} />
      <Row icon={<GlobeIcon />} label={t('menu.language')} value={langName} onClick={onLanguage} />
      <Row icon={<ChevronLeft />} label={t('menu.leaveGame')} onClick={onLeave} danger />
    </Sheet>
  );
}

/** Scores, lowest first, with what the last round added. */
export function ScoresSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useStore((x) => x);
  const view = s.view!;
  const max = view.settings.loseThreshold;
  const rows = [...view.players].sort((a, b) => a.score - b.score);
  const nameOf = (id: string) => (id === view.you ? t('you.label') : s.players.find((p) => p.id === id)?.name ?? '?');
  return (
    <Sheet title={t('hdr.scores')} onClose={onClose}>
      <ul className="score-list">
        {rows.map((p) => {
          const pct = Math.min(1, p.score / max);
          const add = s.lastRound?.totals[p.id];
          return (
            <li key={p.id} className={p.lostAtRound !== null ? 'lost' : ''}>
              <span className="nm">{nameOf(p.id)}</span>
              <span className="bar" aria-hidden>
                <i className={pct >= 0.8 ? 'hot' : ''} style={{ width: `${pct * 100}%` }} />
              </span>
              <span className="add">{add !== undefined ? `+${add}` : ''}</span>
              <span className="num">{p.score}</span>
            </li>
          );
        })}
      </ul>
      <p className="sheet-note">{t(view.settings.continueAfterLoss ? 'scores.footCont' : 'scores.foot', { n: max })}</p>
    </Sheet>
  );
}

/** Language picker. */
export function LanguageSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  return (
    <Sheet title={t('menu.language')} onClose={onClose}>
      <div className="choice-list" role="radiogroup" aria-label={t('menu.language')}>
        {LANGS.map((l) => (
          <button
            key={l.lang}
            type="button"
            role="radio"
            aria-checked={lang === l.lang}
            lang={l.lang}
            className={`choice ${lang === l.lang ? 'on' : ''}`}
            onClick={() => {
              setLang(l.lang);
              onClose();
            }}
          >
            <span>{t(l.key)}</span>
            {lang === l.lang && <CheckIcon />}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** How to play (S04). */
export function HelpSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Sheet
      title={t('menu.help')}
      onClose={onClose}
      footer={
        <button type="button" className="btn primary" onClick={onClose}>
          {t('help.gotIt')}
        </button>
      }
    >
      <div className="help">
        <h3>{t('help.h1')}</h3>
        <p>
          {t('help.p1a')} <strong>{t('help.p1b')}</strong> {t('help.p1c')}
        </p>
        <h3>{t('help.h2')}</h3>
        <p>{t('help.p2')}</p>
        <h3>{t('help.h3')}</h3>
        <p>{t('help.p3')}</p>
        <h3>{t('help.h4')}</h3>
        <p>
          <strong>Q</strong> {t('help.q')} <strong>J</strong> {t('help.j')} <strong>K</strong> {t('help.k')}
        </p>
        <h3>{t('help.h5')}</h3>
        <p>{t('help.p5')}</p>
      </div>
    </Sheet>
  );
}
