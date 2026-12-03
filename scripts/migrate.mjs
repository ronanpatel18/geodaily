import { readFile } from 'node:fs/promises';
import { database, transaction } from '../server/db.js';

const db = database();
try {
  await transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(9024061)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    const name = '001_accounts.sql';
    const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name]);
    if (!applied.rowCount) {
      await client.query(await readFile(new URL('../db/' + name, import.meta.url), 'utf8'));
      await client.query('INSERT INTO schema_migrations VALUES ($1)', [name]);
    }
  });
  console.log('Account schema ready.');
} finally {
  await db.end();
}
