import { randomUUID } from 'node:crypto';
import { getDailyLocations } from '../src/lib/locations.js';
import { buildRound } from '../src/lib/round.js';
import { CLUES, ROUND_SECONDS } from '../src/lib/scoring.js';
import { requireInput, RequestError } from './errors.js';

const pageSize = 25;
const roundLimitMs = ROUND_SECONDS * 1000;
const clueIds = new Set(CLUES.map((clue) => clue.id));

function calendarDate(value) {
  requireInput(
    typeof value === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value),
    'Invalid game date.',
  );
  const parsed = new Date(value + 'T00:00:00.000Z');
  requireInput(
    Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value),
    'Invalid game date.',
  );
  return value;
}

function validPin(guess) {
  return (
    Number.isFinite(guess?.lat) &&
    Math.abs(guess.lat) <= 90 &&
    Number.isFinite(guess?.lng) &&
    Math.abs(guess.lng) <= 180
  );
}

export function canonicalRounds(inputs, locations, relaxed) {
  requireInput(
    Array.isArray(inputs) && inputs.length === locations.length,
    'Submit all five rounds.',
  );
  return locations.map((location, index) => {
    const round = inputs[index];
    requireInput(round?.locationId === location.id, 'Unexpected round location.');
    const { guess, elapsedMs, cluesUsed } = round;
    requireInput(guess === null || validPin(guess), 'Invalid map pin.');
    requireInput(
      Number.isSafeInteger(elapsedMs) && elapsedMs >= 0 && (relaxed || elapsedMs <= roundLimitMs),
      'Invalid round time.',
    );
    requireInput(guess !== null || (!relaxed && elapsedMs === roundLimitMs), 'Missing map pin.');
    requireInput(
      Array.isArray(cluesUsed) &&
        cluesUsed.length <= clueIds.size &&
        cluesUsed.every((id) => clueIds.has(id)) &&
        new Set(cluesUsed).size === cluesUsed.length,
      'Invalid clues.',
    );
    return buildRound({
      location,
      guess: guess && { lat: guess.lat, lng: guess.lng },
      relaxed,
      cluesUsed,
      roundStartedAt: 0,
      now: elapsedMs,
    });
  });
}

async function history(db, owner, before) {
  if (before !== null) calendarDate(before);
  const { rows } = await db.query(
    `
    SELECT to_char(game_date, 'YYYY-MM-DD') AS date, relaxed, (result->>'score')::integer AS score
    FROM daily_attempts
    WHERE player_id = $1 AND result IS NOT NULL AND game_date < COALESCE($2::date, 'infinity'::date)
    ORDER BY game_date DESC LIMIT $3`,
    [owner, before, pageSize + 1],
  );
  return { games: rows.slice(0, pageSize), more: rows.length > pageSize };
}

async function startDaily(db, owner, body) {
  requireInput(
    typeof body.timeZone === 'string' && body.timeZone.length <= 100,
    'Invalid time zone.',
  );
  let today;
  try {
    today = new Intl.DateTimeFormat('sv-SE', {
      timeZone: body.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    throw new RequestError(400, 'Invalid time zone.');
  }
  requireInput(
    body.date === today && typeof body.relaxed === 'boolean',
    'Refresh to start today’s daily.',
  );
  const locations = getDailyLocations(today);
  const columns = "id, to_char(game_date, 'YYYY-MM-DD') AS date, relaxed, locations, result";
  const inserted = await db.query(
    `INSERT INTO daily_attempts (id, player_id, game_date, relaxed, locations)
    VALUES ($1, $2, $3, $4, $5) ON CONFLICT (player_id, game_date) DO NOTHING RETURNING ${columns}`,
    [randomUUID(), owner, today, body.relaxed, JSON.stringify(locations)],
  );
  if (inserted.rowCount) return inserted.rows[0];
  const existing = await db.query(
    `SELECT ${columns} FROM daily_attempts WHERE player_id = $1 AND game_date = $2`,
    [owner, today],
  );
  return existing.rows[0];
}

async function finishDaily(db, owner, body) {
  requireInput(
    typeof body.attempt === 'string' &&
      /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(body.attempt),
    'Invalid daily attempt.',
  );
  const args = [body.attempt, owner];
  const { rows } = await db.query(
    `SELECT relaxed, locations, to_char(game_date, 'YYYY-MM-DD') AS date, result
    FROM daily_attempts WHERE id = $1 AND player_id = $2`,
    args,
  );
  if (!rows.length) throw new RequestError(404, 'Daily attempt unavailable for this account.');
  const { locations, relaxed, date, result } = rows[0];
  if (result) return { result };
  const rounds = canonicalRounds(body.rounds, locations, relaxed);
  const score = rounds.reduce((sum, round) => sum + round.score.total, 0);
  const saved = await db.query(
    `UPDATE daily_attempts SET result = $3
    WHERE id = $1 AND player_id = $2 AND result IS NULL RETURNING result`,
    [...args, JSON.stringify({ rounds, relaxed, date, score })],
  );
  if (saved.rowCount) return saved.rows[0];
  // Another device completed this attempt while this request was being scored.
  const existing = await db.query(
    'SELECT result FROM daily_attempts WHERE id = $1 AND player_id = $2',
    args,
  );
  return existing.rows[0];
}

export async function daily(db, action, user, body, params) {
  switch (action) {
    case 'today': {
      const date = calendarDate(params.get('before'));
      const { rows } = await db.query(
        'SELECT result FROM daily_attempts WHERE player_id = $1 AND game_date = $2',
        [user.id, date],
      );
      return { result: rows[0]?.result ?? null };
    }
    case 'history':
      return history(db, user.id, params.get('before'));
    case 'start':
      return startDaily(db, user.id, body);
    case 'finish':
      return finishDaily(db, user.id, body);
    default:
      throw new RequestError(404, 'Unknown daily action.');
  }
}
