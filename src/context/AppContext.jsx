import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { loadStats, resetStats, saveStats } from '../lib/stats';
import { applyTheme, LIGHT_QUERY, resolveTheme } from '../lib/theme';

const SETTINGS_KEY = 'geodaily.settings.v1';
const AppContext = createContext(null);

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { relaxed: false, units: 'km', theme: 'dark', ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { relaxed: false, units: 'km', theme: 'dark' };
}

export function AppProvider({ children, owner }) {
  const [settings, setSettings] = useState(loadSettings);
  const [stats, setStats] = useState(() => loadStats(owner));
  const [prefersLight, setPrefersLight] = useState(() => window.matchMedia(LIGHT_QUERY).matches);
  const theme = resolveTheme(settings.theme, prefersLight);

  useEffect(() => {
    const query = window.matchMedia(LIGHT_QUERY);
    const onChange = (e) => setPrefersLight(e.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  // Layout effect: the tokens must be in place before the maps' effects read them.
  useLayoutEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [settings]);
  useEffect(() => saveStats(stats, owner), [stats, owner]);

  const updateSetting = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);
  const addGame = useCallback((game) => setStats((s) => ({ ...s, games: [...s.games.filter(g => game.mode !== 'daily' || g.mode !== 'daily' || g.date !== game.date), game] })), []);
  const reset = useCallback(() => setStats(resetStats()), []);

  const value = useMemo(
    () => ({ settings, theme, updateSetting, stats, addGame, reset }),
    [settings, theme, updateSetting, stats, addGame, reset],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export const useApp = () => useContext(AppContext);
