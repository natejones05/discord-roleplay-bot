import type { Client } from 'discord.js';
import { logger } from './config/logger.js';
import { runtimeEnv } from './config/env.js';
import { closePool, query } from './db/pool.js';
import { createClient, login } from './discord/client.js';

async function main(): Promise<void> {
  const { nodeEnv, logLevel } = runtimeEnv();
  logger.info('starting', { nodeEnv, logLevel });

  // fail here instead of on someone's first message
  const { rows } = await query<{ version: string }>('select version()');
  logger.info('database ready', { server: rows[0]?.version.split(' ').slice(0, 2).join(' ') });

  const client = createClient();
  await login(client);

  shutdownOn(['SIGINT', 'SIGTERM'], client);
}

function shutdownOn(signals: NodeJS.Signals[], client: Client): void {
  let closing = false;

  for (const signal of signals) {
    process.on(signal, () => {
      if (closing) return;
      closing = true;

      logger.info('shutting down', { signal });
      void Promise.allSettled([client.destroy(), closePool()]).then(() => process.exit(0));
    });
  }
}

main().catch(async (error) => {
  logger.error('failed to start', { error });
  await closePool().catch(() => undefined);
  process.exit(1);
});
