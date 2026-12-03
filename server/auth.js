import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { transaction } from './db.js';
import { RequestError, requireInput } from './errors.js';

const derive = promisify(scrypt);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const key = (password, salt) =>
  derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 });
const secure = () => Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
const cookieName = () => (secure() ? '__Host-geodaily' : 'geodaily_dev');
const cookie = (token, age) =>
  cookieName() +
  '=' +
  token +
  '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
  age +
  (secure() ? '; Secure' : '');

function tokenDigest(req) {
  const item = (req.headers.cookie || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(cookieName() + '='));
  const token = item?.slice(cookieName().length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

export async function identity(db, req) {
  const token = tokenDigest(req);
  if (!token) return null;
  const { rows } = await db.query(
    'SELECT p.id,p.username FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.digest=$1 AND s.expires_at>now()',
    [token],
  );
  return rows[0] ?? null;
}

async function throttle(db, bucket, limit) {
  await db.query('DELETE FROM auth_limits WHERE expires_at<=now()');
  const { rowCount } = await db.query(
    `INSERT INTO auth_limits VALUES ($1,1,now()+interval '15 minutes')
    ON CONFLICT (bucket) DO UPDATE SET attempts=auth_limits.attempts+1 WHERE auth_limits.attempts<$2 RETURNING attempts`,
    [digest(bucket), limit],
  );
  if (!rowCount) throw new RequestError(429, 'Too many attempts. Try again in 15 minutes.');
}

async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return ['scrypt-v1', salt, (await key(password, salt)).toString('hex')].join('$');
}

async function session(client, id) {
  const token = randomBytes(32).toString('hex');
  await client.query('DELETE FROM player_sessions WHERE expires_at<=now()');
  await client.query("INSERT INTO player_sessions VALUES ($1,$2,now()+interval '30 days')", [
    digest(token),
    id,
  ]);
  return cookie(token, 30 * 86400);
}

export async function authenticate(db, action, req, res, body) {
  if (action === 'logout') {
    await db.query('DELETE FROM player_sessions WHERE digest=$1', [tokenDigest(req)]);
    res.setHeader('Set-Cookie', cookie('', 0));
    return {};
  }
  const { username, password, recoveryCode } = body;
  const ip = process.env.VERCEL
    ? req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress
    : req.socket.remoteAddress;
  await throttle(db, 'ip/' + ip, 50);
  requireInput(
    typeof username === 'string' && /^[a-zA-Z0-9_]{3,24}$/.test(username),
    'Use 3–24 letters, numbers, or underscores for your username.',
  );
  requireInput(
    typeof password === 'string' && password.length >= 1 && password.length <= 128,
    'Enter a password up to 128 characters.',
  );
  if (action !== 'login')
    requireInput(password.length >= 15, 'Use a password of at least 15 characters.');
  await throttle(db, action + '/' + username.toLowerCase(), 12);

  if (action === 'register') {
    const code = randomBytes(20).toString('hex').match(/.{5}/g).join('-');
    const user = { id: randomUUID(), username };
    const hash = await passwordHash(password);
    const issued = await transaction(db, async (client) => {
      const inserted = await client.query(
        'INSERT INTO players VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [user.id, username, hash, digest(code)],
      );
      if (!inserted.rowCount) throw new RequestError(409, 'That username is taken.');
      return session(client, user.id);
    });
    res.setHeader('Set-Cookie', issued);
    return { user, recoveryCode: code };
  }
  if (action === 'recover') {
    requireInput(
      typeof recoveryCode === 'string' && recoveryCode.length <= 64,
      'Enter your recovery code.',
    );
    await transaction(db, async (client) => {
      const consumed = await client.query(
        'UPDATE players SET recovery_digest=NULL WHERE lower(username)=lower($1) AND recovery_digest=$2 RETURNING id',
        [username, digest(recoveryCode.trim().toLowerCase())],
      );
      if (!consumed.rowCount) throw new RequestError(401, 'Incorrect username or recovery code.');
      const id = consumed.rows[0].id;
      await client.query('UPDATE players SET password_hash=$2 WHERE id=$1', [
        id,
        await passwordHash(password),
      ]);
      await client.query('DELETE FROM player_sessions WHERE player_id=$1', [id]);
    });
    return {};
  }
  const { rows } = await db.query(
    'SELECT id,username,password_hash FROM players WHERE lower(username)=lower($1)',
    [username],
  );
  const user = rows[0];
  const [, salt, stored] = (user?.password_hash || '').split('$');
  const actual = await key(password, salt || 'geodaily-dummy-salt');
  if (!user || !timingSafeEqual(actual, Buffer.from(stored, 'hex')))
    throw new RequestError(401, 'Incorrect username or password.');
  const issued = await transaction(db, async (client) => {
    const current = await client.query(
      'SELECT id FROM players WHERE id=$1 AND password_hash=$2 FOR UPDATE',
      [user.id, user.password_hash],
    );
    if (!current.rowCount) throw new RequestError(401, 'Please sign in again.');
    return session(client, user.id);
  });
  res.setHeader('Set-Cookie', issued);
  return { user: { id: user.id, username: user.username } };
}
