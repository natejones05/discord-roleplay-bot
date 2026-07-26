import pg from 'pg';
import { databaseEnv } from '../config/env.js';
import { logger } from '../config/logger.js';

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  if (pool) return pool;

  const { url, ssl } = databaseEnv();

  // supabase's pooler cert isn't in node's trust store. still encrypted.
  pool = new pg.Pool({
    connectionString: url,
    ssl: ssl ? { rejectUnauthorized: false } : false,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  pool.on('error', (error) => logger.error('idle client error', { error }));

  return pool;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: readonly unknown[],
): Promise<pg.QueryResult<T>> {
  const start = performance.now();
  const result = await getPool().query<T>(text, params as unknown[]);

  logger.debug('query', {
    ms: Math.round(performance.now() - start),
    rows: result.rowCount ?? 0,
    sql: text.replace(/\s+/g, ' ').trim().slice(0, 120),
  });

  return result;
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
