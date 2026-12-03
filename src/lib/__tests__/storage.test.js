import { beforeEach, describe, expect, it } from 'vitest';
import { loadStats, migrateStats, saveStats } from '../stats';
import { clearProgress, loadProgress, saveProgress } from '../progress';
import { initialGameState } from '../round';

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
});

describe('migrateStats', () => {
  it('strips v0.1 mock games and recomputes `since`', () => {
    const out = migrateStats({
      since: '2026-08-01',
      games: [
        { id: 'mock-daily-3', date: '2026-08-02' },
        { id: 'daily-1', date: '2026-11-10' },
        { id: 'practice-2', date: '2026-11-11' },
      ],
    }, '2026-11-12');
    expect(out.games.map((g) => g.id)).toEqual(['daily-1', 'practice-2']);
    expect(out.since).toBe('2026-11-10');
  });

  it('starts empty for garbage input', () => {
    expect(migrateStats(null, '2026-11-12')).toEqual({ since: '2026-11-12', games: [] });
  });

  it('preserves guest history when multiple accounts use a browser', () => {
    const stats = id => ({ games: [{ id, date: '2026-11-12' }] });
    saveStats(stats('guest'));
    saveStats(stats('alice'), 'alice');
    saveStats(stats('bob'), 'bob');
    expect(loadStats().games).toEqual(stats('guest').games);
    expect(loadStats('alice').games).toEqual(stats('alice').games);
    expect(loadStats('bob').games).toEqual(stats('bob').games);
  });
});

describe('daily progress', () => {
  const p = { date: '2026-11-12', mode: 'daily', relaxed: false, locations: [{ id: 'a' }], game: initialGameState() };

  it('round-trips for the same day', () => {
    saveProgress(p);
    expect(loadProgress('2026-11-12')).toMatchObject(p);
  });

  it('ignores progress from another day', () => {
    saveProgress(p);
    expect(loadProgress('2026-11-13')).toBeNull();
  });

  it('clears', () => {
    saveProgress(p);
    clearProgress();
    expect(loadProgress('2026-11-12')).toBeNull();
  });

  it('retains a completed attempt across midnight only for its owner', () => {
    saveProgress(p);
    const pending = { ...p, attempt: 'first', game: { ...p.game, rounds: Array(5).fill({}) } };
    saveProgress(pending, 'alice');
    expect(loadProgress('2026-11-13', 'alice')).toMatchObject(pending);
    expect(loadProgress('2026-11-13', 'bob')).toBeNull();
    expect(loadProgress('2026-11-13')).toBeNull();
    clearProgress('alice', 'first');
    expect(loadProgress('2026-11-12')).toMatchObject(p);
  });

  it('ignores a stale save acknowledgement for an older attempt', () => {
    saveProgress({ ...p, attempt: 'second' }, 'alice');
    clearProgress('alice', 'first');
    expect(loadProgress(p.date, 'alice')?.attempt).toBe('second');
    clearProgress('alice', 'second');
    expect(loadProgress(p.date, 'alice')).toBeNull();
  });
});
