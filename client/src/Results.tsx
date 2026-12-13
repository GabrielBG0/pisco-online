import { hostCmd, sendAction, useStore } from './store';
import { useT } from './useT';

/** Showdown totals, next round button and final standings. Cards themselves are shown face up on the table. */
export function ResultPanel() {
  const t = useT();
  const s = useStore((x) => x);
  const view = s.view!;
  const isHost = s.hostId === s.playerId;
  const nameOf = (id: string) => s.players.find((p) => p.id === id)?.name ?? '?';
  const lr = view.lastRound;
  const me = view.players.find((p) => p.id === view.you)!;
  const over = view.phase === 'GAME_END';

  const lost = view.players.filter((p) => p.lostAtRound !== null).map((p) => nameOf(p.id));
  const leadScore = Math.min(...view.players.map((p) => p.score));
  const lead = view.players.filter((p) => p.score === leadScore).map((p) => nameOf(p.id));
  const showBanner = !over && view.settings.continueAfterLoss && view.firstLossRound !== null && lr?.round === view.firstLossRound;

  return (
    <div className="result">
      {lr && (
        <>
          <h3>{t('show.title', { n: lr.round })}</h3>
          <ul className="totals">
            {view.players.map((p) => (
              <li key={p.id} className={lr.winners.includes(p.id) ? 'win' : ''}>
                <span>{nameOf(p.id)}{lr.winners.includes(p.id) && <b className="badge">{t('show.winner')}</b>}{p.lostAtRound !== null && <b className="badge lostb">{t('score.lost')}</b>}</span>
                <span>+{lr.totals[p.id]}</span>
                <strong>{p.score}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {showBanner && <div className="banner-loss">{t('show.banner', { lost: lost.join(', '), lead: lead.join(', ') })}</div>}
      {over && view.standings && (
        <>
          <h3>{t('final.title')}</h3>
          <ol className="standings">
            {view.standings.map((st) => (
              <li key={st.playerId} className={st.rank === 1 ? 'win' : ''}>
                <b>{st.rank}</b>
                <span>{nameOf(st.playerId)}{st.rank === 1 && <i className="badge">{t('final.winner')}</i>}{st.lostAtRound !== null && <i className="badge lostb">{t('final.lostIn', { n: st.lostAtRound })}</i>}</span>
                <strong>{st.score}</strong>
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="actions">
        {!over && (
          <>
            <button className="btn primary" disabled={me.acked} onClick={() => sendAction({ type: 'ackRound' })}>{t('btn.next')}</button>
            <small className="dim">{t('show.waiting', { n: view.players.filter((p) => p.acked).length, total: view.players.length })}</small>
            {isHost && <button className="btn ghost" onClick={() => hostCmd('forceNext')}>{t('btn.force')}</button>}
            {isHost && view.settings.continueAfterLoss && <button className="btn warn" onClick={() => hostCmd('endGame')}>{t('btn.endGame')}</button>}
          </>
        )}
        {over && isHost && (
          <>
            <button className="btn primary" onClick={() => hostCmd('playAgain')}>{t('btn.playAgain')}</button>
            <button className="btn ghost" onClick={() => hostCmd('lobby')}>{t('btn.backLobby')}</button>
          </>
        )}
        {over && !isHost && <small className="dim">{t('final.waitHost')}</small>}
      </div>
    </div>
  );
}
