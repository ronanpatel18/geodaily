import { afterEach, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import handler from '../../api/account.js';
import { authenticate, identity } from '../auth.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function response() {
  return { setHeader: vi.fn(), end: vi.fn(), statusCode: 200 };
}

function post(action) {
  return {
    url: '/api/account?action=' + action,
    method: 'POST',
    headers: {
      host: 'geo.example',
      origin: 'https://geo.example',
      'content-type': 'application/json',
    },
    body: {},
  };
}

it.each(['', 'unrelated=1', 'geodaily_dev=broken'])(
  'handles guest cookies without a database query',
  async (cookie) => {
    const db = { query: vi.fn() };
    expect(await identity(db, { headers: { cookie } })).toBeNull();
    expect(db.query).not.toHaveBeenCalled();
  },
);

it('reads only the host-bound HTTPS session in production and expires it on logout', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  const token = randomBytes(32).toString('hex');
  const user = { id: 'player', username: 'Player' };
  const db = { query: vi.fn().mockResolvedValue({ rows: [user] }) };
  const req = { headers: { cookie: 'geodaily_dev=' + token } };
  expect(await identity(db, req)).toBeNull();
  req.headers.cookie += '; __Host-geodaily=' + token;
  expect(await identity(db, req)).toEqual(user);
  const [, [storedDigest]] = db.query.mock.calls[0];
  expect(storedDigest).toMatch(/^[0-9a-f]{64}$/);
  expect(storedDigest).not.toBe(token);
  const res = response();
  await authenticate(db, 'logout', req, res, {});
  expect(db.query.mock.calls[1][1]).toEqual([storedDigest]);
  expect(res.setHeader).toHaveBeenCalledWith(
    'Set-Cookie',
    '__Host-geodaily=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure',
  );
});

it.each([undefined, 'null', 'http://geo.example', 'https://other.example'])(
  'checks the origin before accepting credentials',
  async (origin) => {
    vi.stubEnv('NODE_ENV', 'production');
    const req = post('login');
    req.headers.origin = origin;
    const res = response();
    await handler(req, res);
    expect(res.statusCode).toBe(403);
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  },
);

it('reports malformed JSON from the platform body parser as a client error', async () => {
  const req = post('register');
  Object.defineProperty(req, 'body', {
    get() {
      throw new SyntaxError();
    },
  });
  const res = response();
  await handler(req, res);
  expect(res.statusCode).toBe(400);
});

it('limits request size before reading or parsing the body', async () => {
  const req = post('recover');
  req.headers['content-length'] = '20000';
  const read = vi.fn();
  Object.defineProperty(req, 'body', { get: read });
  const res = response();
  await handler(req, res);
  expect(res.statusCode).toBe(413);
  expect(read).not.toHaveBeenCalled();
});

it('sets the supported method on a rejected request', async () => {
  const req = post('logout');
  req.method = 'GET';
  const res = response();
  await handler(req, res);
  expect(res.statusCode).toBe(405);
  expect(res.setHeader).toHaveBeenCalledWith('Allow', 'POST');
});

it('returns a retryable error before processing credentials when rate-limited', async () => {
  const db = { query: vi.fn().mockResolvedValue({ rowCount: 0 }) };
  const req = { headers: {}, socket: { remoteAddress: '127.0.0.1' } };
  await expect(authenticate(db, 'login', req, response(), {})).rejects.toMatchObject({
    status: 429,
  });
});
