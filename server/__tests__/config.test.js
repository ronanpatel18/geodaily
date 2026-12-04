import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/account.js';
import { checkEnv } from '../../scripts/check-env.mjs';

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; },
  };
}

describe('missing DATABASE_URL', () => {
  const saved = process.env.DATABASE_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
    vi.restoreAllMocks();
  });

  it('returns a generic 503 for a signed-out session check and logs the configuration cause', async () => {
    delete process.env.DATABASE_URL;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = mockRes();
    await handler({ url: '/api/account?action=session', method: 'GET', headers: {} }, res);
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).error).toContain('unavailable');
    expect(res.body).not.toContain('DATABASE_URL');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('missing_database_url'));
  });
});

describe('checkEnv build guard', () => {
  it('passes outside Vercel (local builds)', () => {
    expect(checkEnv({})).toEqual({ ok: true });
  });
  it('fails a Production build without DATABASE_URL', () => {
    const result = checkEnv({ VERCEL_ENV: 'production' });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('DATABASE_URL');
  });
  it('only warns for Preview builds', () => {
    const result = checkEnv({ VERCEL_ENV: 'preview' });
    expect(result.ok).toBe(true);
    expect(result.warning).toContain('preview');
  });
  it('passes when DATABASE_URL is set, without echoing it', () => {
    const result = checkEnv({ VERCEL_ENV: 'production', DATABASE_URL: 'postgres://secret' });
    expect(result).toEqual({ ok: true });
  });
});
