import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logger } from '../config/logger.js';
import { closePool, getPool, query } from './pool.js';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');

async function applied(): Promise<Set<string>> {
  await query(`
    create table if not exists schema_migrations (
      name        text primary key,
      applied_at  timestamptz not null default now()
    )
  `);

  const { rows } = await query<{ name: string }>('select name from schema_migrations');
  return new Set(rows.map((row) => row.name));
}

export async function migrate(): Promise<void> {
  const done = await applied();
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  const pending = files.filter((f) => !done.has(f));

  if (!pending.length) {
    logger.info('migrations up to date', { applied: done.size });
    return;
  }

  for (const file of pending) {
    const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
    const client = await getPool().connect();

    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('insert into schema_migrations (name) values ($1)', [file]);
      await client.query('COMMIT');
      logger.info('applied migration', { file });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
    } finally {
      client.release();
    }
  }

  logger.info('migrations complete', { applied: pending.length });
}

// run directly: npm run migrate
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  migrate()
    .then(closePool)
    .catch(async (error) => {
      logger.error('migration failed', { error });
      await closePool();
      process.exit(1);
    });
}
