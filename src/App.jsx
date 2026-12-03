import { useCallback, useEffect, useState } from 'react';
import AccountScreen from './components/account/AccountScreen';
import HistoryScreen from './components/account/HistoryScreen';
import { useAccount } from './context/AccountContext';
import { account } from './lib/account';
import HomeScreen from './components/home/HomeScreen';
import GameScreen from './components/game/GameScreen';
import SummaryScreen from './components/summary/SummaryScreen';
import StatsScreen from './components/stats/StatsScreen';
import { useApp } from './context/AppContext';
import { getDailyLocations, getPracticeLocations } from './lib/locations';
import { findDaily } from './lib/stats';
import { dailyNumber, dateKey } from './lib/format';
import { hasStreetView, snapAll } from './lib/streetview';
import { clearProgress, loadProgress, saveProgress } from './lib/progress';
import { initialGameState } from './lib/round';

/** Lightweight screen state machine: home | loading | game | summary | stats */
export default function App() {
  const { stats, settings, addGame } = useApp();
  const [screen, setScreen] = useState('home');
  // Active game: { mode, date, relaxed, locations, initial?, nonce }
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const { user } = useAccount();
  const [remoteDone, setRemoteDone] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const today = dateKey();
  useEffect(() => {
    if (!user || screen !== 'home') return;
    let active = true;
    account('today', null, today, user.id)
      .then((data) => {
        if (active) setRemoteDone(data.result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [user, today, screen]);

  function showDaily(done) {
    setResult({
      mode: 'daily',
      rounds: done.rounds,
      relaxed: done.relaxed,
      dateKey: done.date,
      dailyNo: dailyNumber(done.date),
    });
    setScreen('summary');
  }

  // Curated locations carry a panoId already; only entries without one are snapped at runtime.
  const prepare = async (picked) => {
    if (!hasStreetView || picked.every((l) => l.panoId)) return picked;
    setScreen('loading');
    return snapAll(picked);
  };

  const startPractice = async () => {
    const locations = await prepare(getPracticeLocations());
    setSession({
      mode: 'practice',
      date: dateKey(),
      relaxed: settings.relaxed,
      locations,
      nonce: Date.now(),
    });
    setScreen('game');
  };

  const startDaily = async () => {
    const key = dateKey();
    setError('');
    if (!user && findDaily(stats.games, key)?.rounds) return navigate('summary');

    // Resume a daily already in progress — never deal a fresh copy of today's five.
    const saved = loadProgress(key, user?.id);
    if (user) {
      setScreen('loading');
      try {
        if (saved?.attempt && saved.game.rounds.length === 5) {
          setSession({ ...saved, initial: saved.game, nonce: Date.now() });
        } else {
          const attempt = await account('start', {
            owner: user.id,
            date: key,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            relaxed: settings.relaxed,
          });
          if (attempt.result) return showDaily(attempt.result);
          const initial = saved?.attempt === attempt.id ? saved.game : initialGameState();
          setSession({
            mode: 'daily',
            attempt: attempt.id,
            date: key,
            relaxed: attempt.relaxed,
            locations: attempt.locations,
            initial,
            nonce: Date.now(),
          });
        }
        setScreen('game');
      } catch (e) {
        setError(e.message);
        setScreen('home');
      }
      return;
    }
    if (saved) {
      setSession({
        mode: 'daily',
        date: key,
        relaxed: saved.relaxed,
        locations: saved.locations,
        initial: saved.game,
        nonce: Date.now(),
      });
      return setScreen('game');
    }

    const locations = await prepare(getDailyLocations(key));
    const relaxed = settings.relaxed;
    saveProgress({ date: key, mode: 'daily', relaxed, locations, game: initialGameState() });
    setSession({ mode: 'daily', date: key, relaxed, locations, nonce: Date.now() });
    return setScreen('game');
  };

  const onProgress = useCallback(
    (game) => {
      if (session?.mode !== 'daily') return;
      saveProgress(
        {
          date: session.date,
          mode: 'daily',
          relaxed: session.relaxed,
          locations: session.locations,
          attempt: session.attempt,
          game,
        },
        user?.id,
      );
    },
    [session, user],
  );

  const finish = async (rounds) => {
    if (saving) return;
    if (session.attempt) {
      setSaving(true);
      setError('');
      try {
        const saved = await account('finish', {
          attempt: session.attempt,
          owner: user.id,
          rounds: rounds.map((r) => ({
            locationId: r.location.id,
            guess: r.guess,
            cluesUsed: r.cluesUsed,
            elapsedMs: r.elapsedMs,
          })),
        });
        rounds = saved.result.rounds;
        setRemoteDone(saved.result);
      } catch (e) {
        setError(
          'Daily score awaiting save. ' + e.message + ' Choose the final results action to retry.',
        );
        return;
      } finally {
        setSaving(false);
      }
    }
    const { mode, date: key, relaxed } = session;
    const score = rounds.reduce((s, r) => s + r.score.total, 0);
    const game = {
      id: `${mode}-${Date.now()}`,
      date: key,
      mode,
      relaxed,
      dailyNo: mode === 'daily' ? dailyNumber(key) : null,
      score,
      avgDistanceKm: Math.round(rounds.reduce((s, r) => s + r.distanceKm, 0) / rounds.length),
      cluesUsed: rounds.reduce((s, r) => s + r.cluesUsed.length, 0),
      totalSeconds: rounds.reduce((s, r) => s + r.seconds, 0),
      grades: rounds.map((r) => r.grade),
      ...(mode === 'daily' ? { rounds } : {}),
    };
    addGame(game);
    if (mode === 'daily') clearProgress(user?.id, session.attempt);
    setResult({ mode, rounds, relaxed, dateKey: key, dailyNo: game.dailyNo });
    setSession(null);
    setScreen('summary');
  };

  function navigate(target) {
    setError('');
    if (target === 'summary') {
      if (user && remoteDone?.date === dateKey()) return showDaily(remoteDone);
      const done = findDaily(stats.games, dateKey());
      if (!done?.rounds) return setScreen('home');
      setResult({
        mode: 'daily',
        rounds: done.rounds,
        relaxed: done.relaxed,
        dateKey: done.date,
        dailyNo: done.dailyNo,
      });
    }
    return setScreen(target);
  }

  switch (screen) {
    case 'history':
      return user ? (
        <HistoryScreen onNavigate={navigate} owner={user.id} />
      ) : (
        <AccountScreen onNavigate={navigate} />
      );
    case 'account':
      return <AccountScreen onNavigate={navigate} />;
    case 'loading':
      return (
        <div className="screen screen--center">
          <p className="muted">Loading daily locations…</p>
        </div>
      );
    case 'game':
      return (
        <>
          {saving && (
            <p className="save-notice" role="status">
              Saving daily score…
            </p>
          )}
          {error && (
            <div className="save-notice" role="alert">
              {error}{' '}
              <button className="link-btn" onClick={() => navigate('account')}>
                Account
              </button>
            </div>
          )}
          <GameScreen
            key={session.nonce}
            mode={session.mode}
            relaxed={session.relaxed}
            locations={session.locations}
            initial={session.initial}
            onProgress={onProgress}
            saving={saving}
            onFinish={finish}
            onQuit={() => {
              setSession(null);
              setScreen('home');
            }}
          />
        </>
      );
    case 'summary':
      return <SummaryScreen result={result} onNavigate={navigate} onPractice={startPractice} />;
    case 'stats':
      return <StatsScreen onNavigate={navigate} />;
    default:
      return (
        <>
          {error && (
            <p role="alert" className="container">
              {error}
            </p>
          )}
          <HomeScreen
            remoteDone={remoteDone}
            onNavigate={navigate}
            onStartDaily={startDaily}
            onStartPractice={startPractice}
          />
        </>
      );
  }
}
