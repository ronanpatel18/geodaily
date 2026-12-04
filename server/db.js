import pg from 'pg';

// Distinguishes "this deployment was never given a database" from a live database failure,
// so logs point at the deployment settings instead of PostgreSQL.
export class MissingDatabaseConfig extends Error {
  constructor() {
    super('DATABASE_URL is not set for this environment');
    this.code = 'missing_database_url';
  }
}

let pool;
export function database() {
  if (!process.env.DATABASE_URL) throw new MissingDatabaseConfig();
  if (!pool) {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
      allowExitOnIdle: true,
    });
    // A dropped idle connection emits an error independently of a request.
    pool.on('error', () => console.error('GeoDaily database connection interrupted'));
  }
  return pool;
}

export async function transaction(db, run) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
