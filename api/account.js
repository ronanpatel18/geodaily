import { database, MissingDatabaseConfig } from '../server/db.js';
import { authenticate, identity } from '../server/auth.js';
import { daily } from '../server/daily.js';
import { RequestError, requireInput } from '../server/errors.js';

async function readBody(req) {
  const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  requireInput(type === 'application/json', 'Expected JSON.');
  const limit = 16384;
  if (Number(req.headers['content-length']) > limit)
    throw new RequestError(413, 'Request too large.');
  let value;
  try {
    // Vercel parses JSON when this property is first accessed.
    value = req.body;
  } catch {
    throw new RequestError(400, 'Invalid JSON.');
  }
  if (value === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new RequestError(413, 'Request too large.');
      chunks.push(chunk);
    }
    value = Buffer.concat(chunks).toString();
  }
  if (Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value)) > limit)
    throw new RequestError(413, 'Request too large.');
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      throw new RequestError(400, 'Invalid JSON.');
    }
  }
  requireInput(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  return value;
}

const actions = {
  GET: ['session', 'history', 'today'],
  POST: ['register', 'login', 'logout', 'recover', 'start', 'finish'],
};
const authActions = ['register', 'login', 'logout', 'recover'];

function checkOrigin(req) {
  const host = req.headers.host;
  const origin = req.headers.origin;
  const development = !process.env.VERCEL && process.env.NODE_ENV !== 'production';
  if (origin !== 'https://' + host && !(development && origin === 'http://' + host)) {
    throw new RequestError(403, 'Invalid request origin.');
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const action = params.get('action');
    const method = Object.keys(actions).find((key) => actions[key].includes(action));
    if (!method) throw new RequestError(404, 'Unknown endpoint.');
    if (req.method !== method) {
      res.setHeader('Allow', method);
      throw new RequestError(405, 'Unsupported method.');
    }
    let body;
    if (method === 'POST') {
      checkOrigin(req);
      body = await readBody(req);
    }
    const db = database();
    let data;
    if (authActions.includes(action)) data = await authenticate(db, action, req, res, body);
    else {
      const user = await identity(db, req);
      if (action === 'session') data = { user };
      else {
        if (!user) throw new RequestError(401, 'Sign in again to access this daily.');
        const owner = method === 'POST' ? body.owner : params.get('owner');
        if (owner !== user.id)
          throw new RequestError(409, 'The signed-in account changed. Refresh and try again.');
        data = await daily(db, action, user, body, params);
      }
    }
    res.end(JSON.stringify(data));
  } catch (error) {
    if (error instanceof MissingDatabaseConfig) {
      // Configuration problem, not an outage: name the fix in the logs. Clients still get the generic 503.
      console.error(
        'GeoDaily account service error missing_database_url: set DATABASE_URL for this Vercel environment and redeploy',
      );
    } else if (!(error instanceof RequestError)) {
      // Database error messages can contain submitted data or connection details.
      const code = /^[0-9A-Z]{5}$/.test(error?.code) ? error.code : 'unavailable';
      console.error('GeoDaily account service error', code);
    }
    res.statusCode = error instanceof RequestError ? error.status : 503;
    res.end(
      JSON.stringify({
        error:
          error instanceof RequestError
            ? error.message
            : 'Accounts are temporarily unavailable. Please retry.',
      }),
    );
  }
}
