import { hostCmd, useStore } from '../store';
import { useT } from '../useT';
import { Toast } from '../components/Toast';

/** Game over: winner, standings with bars, then play again or back to the lobby (host). */
export function FinalStandings({ onSeeHands, onLeave }: { onSeeHands: () => void; onLeave: () => void }) {
  const t = useT();
  const s = useStore((x) => x);
  const view = s.view!;
  const isHost = s.hostId === s.playerId;
  const st = view.standings ?? [];
  const nameOf = (id: string) => (id === view.you ? t('you.label') : s.players.find((p) => p.id === id)?.name ?? '?');
  const winners = st.filter((x) => x.rank === 1);
  const max = view.settings.loseThreshold;
  const rounds = view.lastRound?.round ?? view.round;
  return (
    <main className={`screen final ${st.length > 6 ? 'compact' : ''}`}>
      <Toast />
      <p className="final-over">{rounds === 1 ? t('final.overOne') : t('final.over', { n: rounds })}</p>
      <h1 className="final-title">
        {winners.length > 1 ? t('final.tie', { names: winners.map((w) => nameOf(w.playerId)).join(', ') }) : t('final.wins', { name: nameOf(winners[0]?.playerId ?? '') })}
      </h1>
      {winners[0] && <p className="final-sub">{t('final.lowest', { n: winners[0].score })}</p>}
      <ol className={`standings ${st.length > 6 ? 'compact' : ''}`}>
        {st.map((x) => {
          const pct = Math.min(1, x.score / max);
          return (
            <li key={x.playerId} className={x.rank === 1 ? 'first' : ''}>
              <span className="rank">{x.rank}</span>
              <span className="who">
                <strong>{nameOf(x.playerId)}</strong>
                {x.lostAtRound !== null && <small className="warn">{t('final.lostIn', { n: x.lostAtRound })}</small>}
                <span className="bar" aria-hidden>
                  <i className={pct >= 0.8 ? 'hot' : ''} style={{ width: `${pct * 100}%` }} />
                </span>
              </span>
              <span className="num">{x.score}</span>
            </li>
          );
        })}
      </ol>
      <button type="button" className="link-btn see-hands" onClick={onSeeHands}>
        {t('final.seeHands')}
      </button>
      {isHost ? (
        <>
          <button type="button" className="btn primary" onClick={() => hostCmd('playAgain')}>
            {t('btn.playAgain')}
          </button>
          <button type="button" className="btn secondary" onClick={() => hostCmd('lobby')}>
            {t('btn.backLobby')}
          </button>
        </>
      ) : (
        <>
          <p className="final-wait">{t('final.waitHostAgain')}</p>
          <button type="button" className="btn secondary" onClick={onLeave}>
            {t('btn.leaveRoom')}
          </button>
        </>
      )}
    </main>
  );
}
