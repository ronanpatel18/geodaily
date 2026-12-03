import { dateKey } from './format';

/**
 * The daily challenge in progress, saved after every change so a refresh or
 * "leave" resumes exactly where the player was instead of offering a replay.
 * Shape: { version, date, mode: 'daily', relaxed, locations, game }
 */
const KEY = 'geodaily.progress.v1';

export function loadProgress(today = dateKey(), owner) {
  try {
    const p = JSON.parse(localStorage.getItem(owner ? KEY + '.' + owner : KEY));
    if (p?.version !== 1 || p.mode !== 'daily' || !Array.isArray(p.locations) || !Array.isArray(p.game?.rounds)) return null;
    if (!Number.isInteger(p.game.roundIndex) || !p.locations[p.game.roundIndex]) return null;
    if (owner && !p.attempt) return null;
    if (p.date === today || (owner && p.game.rounds.length === 5)) return p;
  } catch {
    /* unreadable: treat as no progress */
  }
  return null;
}

export function saveProgress(progress, owner) {
  try {
    localStorage.setItem(owner ? KEY + '.' + owner : KEY, JSON.stringify({ version: 1, ...progress }));
  } catch {
    /* storage unavailable: progress lives only in memory */
  }
}

export function clearProgress(owner, attempt) {
  const key = owner ? KEY + '.' + owner : KEY;
  try {
    // A delayed completion in another tab can arrive after the next daily starts.
    if (attempt && JSON.parse(localStorage.getItem(key))?.attempt !== attempt) return;
    localStorage.removeItem(key);
  } catch { /* ignore */ }
}
