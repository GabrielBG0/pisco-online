import { MenuIcon, ScoresIcon } from '../components/Icons';
import { useT } from '../useT';

/** "Round N" and the room code, with the scores and menu buttons. */
export function TableHeader({ title, code, onScores, onMenu }: { title: string; code: string; onScores: () => void; onMenu: () => void }) {
  const t = useT();
  return (
    <header className="table-header">
      <h1>
        <span className="round">{title}</span> <span className="code">{code}</span>
      </h1>
      <button type="button" className="btn-icon quiet" onClick={onScores} aria-label={t('hdr.scores')}>
        <ScoresIcon />
      </button>
      <button type="button" className="btn-icon quiet" onClick={onMenu} aria-label={t('hdr.menu')}>
        <MenuIcon />
      </button>
    </header>
  );
}
