// Build-time guard for server configuration. Vercel exposes project environment variables
// to the build, so a Production deploy without DATABASE_URL is caught here instead of
// surfacing later as a 503 from /api/account. Never prints the value itself.
import { pathToFileURL } from 'node:url';

export function checkEnv(env = process.env) {
  const target = env.VERCEL_ENV;
  if (!target || env.DATABASE_URL) return { ok: true };
  const message =
    `DATABASE_URL is not set for the Vercel ${target} environment, so accounts would return 503. ` +
    'Set it in Project Settings → Environment Variables (pooled connection string), run `npm run db:migrate` ' +
    'against that database, then redeploy. See DEPLOY.md → "Accounts return 503".';
  // Production must have accounts; previews can still be useful for frontend review.
  return target === 'production' ? { ok: false, message } : { ok: true, warning: message };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = checkEnv();
  if (result.warning) console.warn(`Warning: ${result.warning}`);
  if (!result.ok) {
    console.error(`Error: ${result.message}`);
    process.exit(1);
  }
}
