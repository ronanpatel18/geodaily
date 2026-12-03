import { useEffect, useState } from 'react';
import { account } from '../../lib/account';
import { mediumDate, dailyNumber, formatNumber } from '../../lib/format';
import AppHeader from '../common/AppHeader';

export default function HistoryScreen({ onNavigate, owner }) {
  const [games, setGames] = useState([]);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState({ before: null });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError('');
    account('history', null, page.before, owner)
      .then((data) => {
        if (!active) return;
        setGames((previous) => (page.before ? [...previous, ...data.games] : data.games));
        setMore(data.more);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [page, owner]);
  return (
    <div className="screen">
      <AppHeader variant="history" onNavigate={onNavigate} />
      <main className="container">
        <h1>Daily history</h1>
        <section className="card">
          {games.length > 0 && (
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Mode</th>
                    <th>Score</th>
                  </tr>
                </thead>
                <tbody>
                  {games.map((game) => (
                    <tr key={game.date}>
                      <td>
                        {mediumDate(game.date)} · #{dailyNumber(game.date)}
                      </td>
                      <td>{game.relaxed ? 'Relaxed' : 'Timed'}</td>
                      <td>{formatNumber(game.score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {busy && <p role="status">Loading daily scores…</p>}
          {!busy && !error && !games.length && (
            <p>Finish a daily while signed in to see your first score here.</p>
          )}
          {error && (
            <p role="alert">
              {error}{' '}
              <button className="link-btn" onClick={() => setPage({ ...page })}>
                Retry
              </button>
            </p>
          )}
          {!busy && !error && more && (
            <button className="link-btn" onClick={() => setPage({ before: games.at(-1).date })}>
              Older scores
            </button>
          )}
        </section>
      </main>
    </div>
  );
}
