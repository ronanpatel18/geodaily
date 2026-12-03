import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import handler from '../../api/account.js';
import { database } from '../db.js';
import { addDays, dateKey } from '../../src/lib/format.js';
import { canonicalRounds } from '../daily.js';
import { buildRound } from '../../src/lib/round.js';

const location = { id: 'test', lat: 1, lng: 2 };
const guess = { lat: 0, lng: 1 };
const round = { locationId: 'test', guess, elapsedMs: 45329, cluesUsed: ['region'] };
it('preserves fractional scoring and rejects invalid round evidence', () => {
  expect(canonicalRounds([round], [location], false)[0]).toEqual(
    buildRound({
      location,
      guess,
      roundStartedAt: 0,
      now: 45329,
      relaxed: false,
      cluesUsed: ['region'],
    }),
  );
  for (const patch of [
    { guess: { lat: 91, lng: 0 } },
    { guess: { lat: 0, lng: '0' } },
    { elapsedMs: -1 },
    { elapsedMs: 120001 },
    { cluesUsed: ['region', 'region'] },
    { cluesUsed: ['other'] },
    { locationId: 'other' },
    { guess: null },
  ]) {
    expect(() => canonicalRounds([{ ...round, ...patch }], [location], false)).toThrow();
  }
  expect(
    canonicalRounds([{ ...round, guess: null, elapsedMs: 120000 }], [location], false)[0].score
      .total,
  ).toBe(0);
  expect(
    canonicalRounds([{ ...round, elapsedMs: 150000, score: { total: 5000 } }], [location], true)[0]
      .score.speed,
  ).toBe(0);
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('accounts against PostgreSQL', () => {
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  let admin, server, origin;
  const password = 'a test phrase for integration';
  const previous = process.env.DATABASE_URL;
  async function call(action, body, cookie = '', query = '') {
    const res = await fetch(origin + '/api/account?action=' + action + query, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, origin, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return {
      status: res.status,
      data: await res.json(),
      cookie: res.headers.get('set-cookie')?.split(';')[0],
      headers: res.headers,
    };
  }
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await admin.connect();
    await admin.query('CREATE SCHEMA ' + schema);
    const url = new URL(process.env.TEST_DATABASE_URL);
    url.searchParams.set('options', '-c search_path=' + schema);
    process.env.DATABASE_URL = url.href;
    await database().query(
      await readFile(new URL('../../db/001_accounts.sql', import.meta.url), 'utf8'),
    );
    server = createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await database().end();
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    await admin.end();
    if (previous) process.env.DATABASE_URL = previous;
    else delete process.env.DATABASE_URL;
  });
  it('registers unique users, returns the recovery code once, and validates inputs', async () => {
    const duplicates = await Promise.all(
      ['Alice', 'alice'].map((username) => call('register', { username, password })),
    );
    expect(duplicates.map((r) => r.status).sort()).toEqual([200, 409]);
    const a = duplicates.find((r) => r.status === 200);
    const b = await call('register', { username: 'Bob', password: '12345678' });
    expect(b.status).toBe(200);
    expect(a.headers.get('set-cookie')).toMatch(/HttpOnly.*Max-Age=/);
    expect(a.headers.get('cache-control')).toContain('no-store');
    expect(a.data.recoveryCode).toMatch(/^([a-f0-9]{5}-){7}[a-f0-9]{5}$/);
    expect((await call('register', { username: '?', password })).status).toBe(400);
    expect((await call('register', { username: 'Valid', password: '1234567' })).status).toBe(400);
    expect((await call('login', { username: 'Alice', password: 'wrong' })).status).toBe(401);
    expect((await call('session', null, a.cookie)).data).toEqual({ user: a.data.user });
    expect((await call('login', { username: 'ALICE', password })).data).toEqual({
      user: a.data.user,
    });
    const secrets = await database().query(
      'SELECT recovery_digest,password_hash FROM players WHERE id=$1',
      [a.data.user.id],
    );
    expect(secrets.rows[0].recovery_digest).not.toBe(a.data.recoveryCode);
    expect(secrets.rows[0].password_hash).not.toContain(password);
  });
  it('locks the date, isolates accounts, and accepts the first completion once', async () => {
    const [a, b] = await Promise.all(
      ['PlayerOne', 'PlayerTwo'].map((username) => call('register', { username, password })),
    );
    const owner = a.data.user.id;
    const start = {
      owner,
      date: dateKey(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      relaxed: false,
    };
    expect((await call('start', { ...start, date: '2020-01-01' }, a.cookie)).status).toBe(400);
    const starts = await Promise.all(
      [false, true].map((relaxed) => call('start', { ...start, relaxed }, a.cookie)),
    );
    expect(starts.map((r) => r.status)).toEqual([200, 200]);
    const attempt = starts[0].data;
    expect(starts[1].data).toEqual(attempt);
    const rounds = attempt.locations.map((l) => ({ ...round, locationId: l.id }));
    const body = { owner, attempt: attempt.id, rounds };
    expect((await call('finish', body, b.cookie)).status).toBe(409);
    expect((await call('finish', { ...body, owner: b.data.user.id }, b.cookie)).status).toBe(404);
    expect((await call('finish', { ...body, rounds: [] }, a.cookie)).status).toBe(400);
    const [one, two] = await Promise.all(
      [body, { ...body, rounds: rounds.map((r) => ({ ...r, guess: location })) }].map((data) =>
        call('finish', data, a.cookie),
      ),
    );
    expect([one.status, two.status]).toEqual([200, 200]);
    expect(one.data).toEqual(two.data);
    expect((await call('finish', body, a.cookie)).data).toEqual(one.data);
    expect((await call('history', null, a.cookie, '&owner=' + owner)).data.games).toHaveLength(1);
    expect((await call('history', null, b.cookie, '&owner=' + b.data.user.id)).data.games).toEqual(
      [],
    );
    expect((await call('history')).status).toBe(401);
    expect((await call('start', start, a.cookie)).data.result).toEqual(one.data.result);
  });
  it('finishes a local daily after midnight under its original game date', async () => {
    const player = await call('register', { username: 'NightOwl', password });
    const owner = player.data.user.id;
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-03-08T04:59:00Z'));
      const beforeMidnight = {
        owner,
        date: '2026-03-07',
        timeZone: 'America/New_York',
        relaxed: true,
      };
      const started = await call('start', beforeMidnight, player.cookie);
      expect(started.status).toBe(200);
      vi.setSystemTime(new Date('2026-03-08T05:01:00Z'));
      expect((await call('start', beforeMidnight, player.cookie)).status).toBe(400);
      const finished = await call(
        'finish',
        {
          owner,
          attempt: started.data.id,
          rounds: started.data.locations.map((l) => ({ ...round, locationId: l.id })),
        },
        player.cookie,
      );
      expect(finished.data.result.date).toBe('2026-03-07');
      const next = await call('start', { ...beforeMidnight, date: '2026-03-08' }, player.cookie);
      expect(next.status).toBe(200);
      expect(next.data.id).not.toBe(started.data.id);
      expect(next.data.result).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('paginates completed games in descending date order and rejects invalid cursors', async () => {
    const player = await call('register', { username: 'Historian', password });
    const owner = player.data.user.id;
    const days = Array.from({ length: 28 }, (_, i) => addDays('2026-02-01', i));
    for (const [index, day] of days.entries()) {
      await database().query(
        `INSERT INTO daily_attempts (id,player_id,game_date,relaxed,locations,result)
        VALUES ($1,$2,$3,false,'[]',$4)`,
        [randomUUID(), owner, day, index === 27 ? null : JSON.stringify({ score: index })],
      );
    }
    const query = '&owner=' + owner;
    const first = await call('history', null, player.cookie, query);
    expect(first.data.games.map((g) => g.date)).toEqual(days.slice(2, 27).reverse());
    expect(first.data.more).toBe(true);
    const second = await call(
      'history',
      null,
      player.cookie,
      query + '&before=' + first.data.games.at(-1).date,
    );
    expect(second.data.games.map((g) => g.date)).toEqual(days.slice(0, 2).reverse());
    expect(second.data.more).toBe(false);
    for (const cursor of ['2026-02-30', 'bad', '']) {
      expect((await call('history', null, player.cookie, query + '&before=' + cursor)).status).toBe(
        400,
      );
    }
  });
  it('consumes the recovery code atomically, changes the password and revokes sessions', async () => {
    const a = await call('register', { username: 'RecoverMe', password });
    const reset = {
      username: 'RecoverMe',
      password: 'abcdefgh',
      recoveryCode: a.data.recoveryCode,
    };
    expect((await call('recover', { ...reset, password: 'abcdefg' })).status).toBe(400);
    expect((await call('recover', { ...reset, username: 'Bob' })).status).toBe(401);
    const result = await Promise.all([call('recover', reset), call('recover', reset)]);
    expect(result.map((r) => r.status).sort()).toEqual([200, 401]);
    expect((await call('session', null, a.cookie)).data.user).toBeNull();
    expect((await call('login', { username: reset.username, password })).status).toBe(401);
    const login = await call('login', reset);
    expect(login.status).toBe(200);
    expect((await call('logout', {}, login.cookie)).status).toBe(200);
    expect((await call('session', null, login.cookie)).data.user).toBeNull();
  });
  it('rejects cross-origin writes and handles database outages', async () => {
    const cross = await fetch(origin + '/api/account?action=logout', {
      method: 'POST',
      headers: { Origin: 'https://other.example' },
    });
    expect(cross.status).toBe(403);
    delete process.env.DATABASE_URL;
    const outage = await call('session');
    expect(outage.status).toBe(503);
    expect(outage.data.error).toContain('unavailable');
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  });
});
