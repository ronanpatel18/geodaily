import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadStats, resetStats, saveStats } from '../lib/stats';

const SETTINGS_KEY = 'geodaily.settings.v1';
const AppContext = createContext(null);

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { relaxed: false, units: 'km', ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { relaxed: false, units: 'km' };
}

export function AppProvider({ children, owner }) {
  const [settings, setSettings] = useState(loadSettings);
  const [stats, setStats] = useState(() => loadStats(owner));

  useEffect(() => {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [settings]);
  useEffect(() => saveStats(stats, owner), [stats, owner]);

  const updateSetting = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);
  const addGame = useCallback((game) => setStats((s) => ({ ...s, games: [...s.games.filter(g => game.mode !== 'daily' || g.mode !== 'daily' || g.date !== game.date), game] })), []);
  const reset = useCallback(() => setStats(resetStats()), []);

  const value = useMemo(
    () => ({ settings, updateSetting, stats, addGame, reset }),
    [settings, updateSetting, stats, addGame, reset],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export const useApp = () => useContext(AppContext);
