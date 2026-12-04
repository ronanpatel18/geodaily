# GeoDaily deployment

This is the editable React application with the approved blue glass interface.
It includes daily and practice games, a five-round flow, map picking, scoring,
clues, results sharing, settings, saved daily progress, and browser-local stats.
The same-origin account API stores completed daily games in PostgreSQL.

## Run locally

Use Node 24.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Set `VITE_GOOGLE_MAPS_API_KEY` in `.env.local` before running. Use your existing
Google Maps configuration. The Maps JavaScript API must be enabled for the key,
and its allowed HTTP referrers must include your local and deployed origins.
Do not commit `.env.local`.

Without a configured key, the map still loads but Street View shows the
unavailable-view fallback. That fallback is not real Street View gameplay.

## Build

```sh
npm run build
npm run preview
```

The build emits `dist/index.html` plus its JS, CSS, and map worker. Deploy the
whole `dist` directory, not the HTML file alone. `index.html` at the project root
is also regenerated for the design preview. `dev.html` remains the editable
source entry. Use an HTTP server, not a file URL, to serve the app.

## Existing Vercel project

Deploy this source through the repository connected to your existing GeoDaily
Vercel project. `vercel.json` declares npm installation, the Vite build, and the
`dist` output directory. Preserve existing project settings and domain bindings.

Ensure `VITE_GOOGLE_MAPS_API_KEY` is configured in the intended Vercel environment
before building. Vite embeds that value in the client bundle. Rebuild after
changing it. Review a preview deployment before promoting it to your live domain.

Official configuration reference: https://vercel.com/docs/project-configuration

## Account database and deployment

1. Create a **UTF-8 PostgreSQL** database. For this Vercel project, use the Neon Marketplace integration and select the free plan if it meets your usage needs. Confirm the plan before provisioning. Use separate databases or branches for production, previews, and development.
2. Set the provider’s pooled TLS connection string as `DATABASE_URL` in each corresponding Vercel environment. For local development, put the development connection in `.env.local`. This variable is server-only. `VITE_GOOGLE_MAPS_API_KEY` still configures the public map integration.
3. From a trusted shell with Node 24, run `npm ci` and `npm run db:migrate` for each intended database. The migration uses a transaction, an advisory lock, and a schema-version table. The migration role needs schema creation privileges. The runtime role needs read and write access to the account tables. Follow the provider’s backup and restore guidance.
4. Run `npm run dev` to serve both Vite and the local account API. Deploy the repository, including the root `api/` directory, through the existing Vercel project. A static-only server such as `npm run preview` can preview the frontend. Full account testing needs the local development server or a Vercel preview with its database configured.
5. In the preview, register a test user, save the recovery code, complete a daily, reopen its history in another signed-in browser, and test a recovery. Promote after those checks. Both the registration response and password manager entry deserve care: never log request bodies, cookies, recovery codes, or database connection strings.

### Accounts return 503

If `/api/account?action=session` returns 503 even when signed out, the function failed before
querying PostgreSQL. The usual cause is that `DATABASE_URL` is missing from that deployment.
Vercel's function logs show `missing_database_url` for this case. A plain `unavailable` or a
five-character SQLSTATE code means the database was reached or attempted and failed.

1. In the GeoDaily Vercel project, connect a PostgreSQL database if one hasn't been provisioned.
2. In **Settings → Environment Variables**, set `DATABASE_URL` to the database's **pooled**
   connection string and select **Production**. Keep the value private.
3. From the repo, with `DATABASE_URL` pointing at that same database (for example in
   `.env.local`), run `npm run db:migrate`. It prints `Account schema ready.`
4. Redeploy Production so the running function picks up the variable. Environment
   variable changes don't apply to existing deployments.
5. Check that `/api/account?action=session` returns `{"user":null}` when signed out. Then
   register a test account to confirm the tables exist.

`npm run build` runs `scripts/check-env.mjs` first. On Vercel, a **Production** build without
`DATABASE_URL` fails with these instructions, and the previous deployment stays live.
Preview builds only warn, and local builds aren't affected.

### Account data and testing

SQL lives in `db/001_accounts.sql`. The database holds users, hashed passwords, consumed-or-available recovery digests, expiring sessions, authentication rate limits, and one daily attempt per account and game date. Completing a daily stores its server-calculated result. Account and guest progress use separate browser storage keys. Daily history is shared across devices. Practice, local statistics, and unfinished progress are device-specific.

The recovery code is issued at signup. Treat it like a password. The database stores its SHA-256 digest. A successful redemption consumes it, changes the password, and invalidates all sessions in one transaction. This release issues one lifetime recovery code per account. A player who loses both password and unused code has no self-service recovery.

Run `npm test` for unit tests. To include the HTTP/PostgreSQL integration suite, set `TEST_DATABASE_URL` in the test process to a **disposable UTF-8 database** with permission to create schemas. The suite creates and removes a uniquely named test schema. Run `npm run build` to check the production frontend. No standalone lint or type-check script is configured.

## Data and external services

Guest progress, local statistics, and settings are stored in the browser under the existing
GeoDaily keys. They carry over when the deployment uses the same origin. A
separate preview origin has separate storage. Maps use OpenFreeMap and retain
provider attribution; fonts load from Google Fonts. These services require
internet access.

The live deployment and the original linked source folder have not been modified
from this workspace. No credentials are included in this deliverable.
