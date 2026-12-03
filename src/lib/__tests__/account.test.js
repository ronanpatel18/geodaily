import { afterEach, describe, expect, it, vi } from 'vitest';
import { account } from '../account';

afterEach(() => vi.unstubAllGlobals());

describe('account client', () => {
  it('requests history for the displayed account and date cursor', async () => {
    const data = { games: [], more: false };
    const fetch = vi.fn().mockResolvedValue(Response.json(data));
    vi.stubGlobal('fetch', fetch);
    expect(await account('history', null, '2026-11-12', 'alice')).toEqual(data);
    const [url, options] = fetch.mock.calls[0];
    expect(new URL(url, 'https://example.test').searchParams.get('owner')).toBe('alice');
    expect(new URL(url, 'https://example.test').searchParams.get('before')).toBe('2026-11-12');
    expect(options).toMatchObject({ method: 'GET', cache: 'no-store' });
  });

  it('refreshes stale session state after a private request is rejected', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'Account changed.' }, { status: 409 })));
    await expect(account('finish', { owner: 'alice' })).rejects.toThrow('Account changed.');
    expect(dispatchEvent.mock.calls[0][0].type).toBe('geodaily-session-changed');
  });

  it('treats a broken successful response as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{', { headers: { 'Content-Type': 'application/json' } })));
    await expect(account('session')).rejects.toThrow('Accounts are unavailable');
  });
});
