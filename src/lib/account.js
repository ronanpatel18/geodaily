export async function account(action, body, before, owner) {
  const params = new URLSearchParams({ action });
  if (owner) params.set('owner', owner);
  if (before) params.set('before', before);
  const res = await fetch('/api/account?' + params, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !res.headers.get('content-type')?.includes('application/json')) {
    if ((owner || body?.owner) && (res.status === 401 || res.status === 409)) {
      window.dispatchEvent(new Event('geodaily-session-changed'));
    }
    throw new Error(data?.error || 'Accounts are unavailable. Please retry.');
  }
  return data;
}
