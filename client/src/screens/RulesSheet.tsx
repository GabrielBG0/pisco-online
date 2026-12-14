import { setSettings } from '../store';
import { useT } from '../useT';
import { Sheet } from '../components/Overlay';
import { MinusIcon, PlusIcon } from '../components/Icons';
import { DEFAULT_SETTINGS, LIMITS } from '@shared/constants';
import type { Settings } from '@shared/types';

type T = ReturnType<typeof useT>;

/** "Lose at 60 · peek 5 s · turn 30 s" for the lobby's rules row. */
export function rulesSummary(s: Settings, t: T): string {
  const parts = [t('rules.sumLose', { n: s.loseThreshold }), t('rules.sumPeek', { n: s.peekSeconds })];
  if (s.turnTimeoutSeconds) parts.push(t('rules.sumTurn', { n: s.turnTimeoutSeconds }));
  return parts.join(' · ');
}

type NumKey = 'loseThreshold' | 'maxRounds' | 'peekSeconds' | 'finalJumpSeconds' | 'giveSeconds' | 'turnTimeoutSeconds' | 'maxPlayers';
interface Row {
  key: NumKey;
  label: string;
  sub?: string;
  step: number;
  /** Can be turned off (null) below its minimum. */
  off?: boolean;
  secs?: boolean;
}

/** Game rules (L02). The host changes them with steppers; everyone else sees the values. */
export function RulesSheet({ settings, editable, onClose }: { settings: Settings; editable: boolean; onClose: () => void }) {
  const t = useT();
  const rows: Row[] = [
    { key: 'loseThreshold', label: t('rules.lose'), sub: t('rules.loseSub'), step: 5 },
    { key: 'maxRounds', label: t('rules.maxRounds'), step: 1, off: true },
    { key: 'peekSeconds', label: t('rules.peek'), step: 1, secs: true },
    { key: 'finalJumpSeconds', label: t('rules.lastJump'), sub: t('rules.lastJumpSub'), step: 1, secs: true },
    { key: 'giveSeconds', label: t('rules.give'), step: 1, secs: true },
    { key: 'turnTimeoutSeconds', label: t('rules.turn'), sub: t('rules.turnSub'), step: 5, off: true, secs: true },
    { key: 'maxPlayers', label: t('rules.maxPlayers'), step: 1 },
  ];
  const show = (r: Row, v: number | null) => (v === null ? t('rules.off') : r.secs ? t('rules.secs', { n: v }) : String(v));
  const next = (r: Row, v: number | null, dir: 1 | -1): number | null | undefined => {
    const [min, max] = LIMITS[r.key];
    if (v === null) return dir === 1 ? min : undefined;
    const n = v + dir * r.step;
    if (n < min) return r.off ? null : v === min ? undefined : min;
    if (n > max) return v === max ? undefined : max;
    return n;
  };

  const stepper = (r: Row) => {
    const v = settings[r.key];
    const down = next(r, v, -1);
    const up = next(r, v, 1);
    return (
      <div className="rule" key={r.key}>
        <div className="rule-text">
          <span id={`rule-${r.key}`}>{r.label}</span>
          {r.sub && <small>{r.sub}</small>}
        </div>
        <div className="stepper">
          {editable && (
            <button type="button" className="btn-icon quiet" aria-label={t('rules.less', { name: r.label })} disabled={down === undefined} onClick={() => down !== undefined && setSettings({ [r.key]: down })}>
              <MinusIcon />
            </button>
          )}
          <output aria-labelledby={`rule-${r.key}`} aria-live="polite">
            {show(r, v)}
          </output>
          {editable && (
            <button type="button" className="btn-icon quiet" aria-label={t('rules.more', { name: r.label })} disabled={up === undefined} onClick={() => up !== undefined && setSettings({ [r.key]: up })}>
              <PlusIcon />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <Sheet
      title={t('rules.title')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn primary" onClick={onClose}>
            {t('rules.done')}
          </button>
          {editable && (
            <button type="button" className="link-btn" onClick={() => setSettings({ ...DEFAULT_SETTINGS })}>
              {t('rules.reset')}
            </button>
          )}
        </>
      }
    >
      <div className="rules">
        {rows.slice(0, 1).map(stepper)}
        <div className="rule">
          <div className="rule-text">
            <span id="rule-cont">{t('rules.cont')}</span>
            <small>{t('rules.contSub')}</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.continueAfterLoss}
            aria-labelledby="rule-cont"
            className={`switch ${settings.continueAfterLoss ? 'on' : ''}`}
            disabled={!editable}
            onClick={() => setSettings({ continueAfterLoss: !settings.continueAfterLoss })}
          >
            <i />
          </button>
        </div>
        {rows.slice(1).map(stepper)}
      </div>
    </Sheet>
  );
}
