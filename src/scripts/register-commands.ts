import { REST, Routes } from 'discord.js';
import { commands } from '../commands/index.js';
import { discordEnv } from '../config/env.js';
import { logger } from '../config/logger.js';

// guild registration is instant, use that while developing.
// global can take up to an hour to show up.
async function main(): Promise<void> {
  const { token, clientId, guildId } = discordEnv();
  const rest = new REST({ version: '10' }).setToken(token);
  const body = commands.map((command) => command.data);

  const route = guildId
    ? Routes.applicationGuildCommands(clientId, guildId)
    : Routes.applicationCommands(clientId);

  await rest.put(route, { body });

  logger.info('registered commands', {
    count: body.length,
    scope: guildId ? `guild:${guildId}` : 'global',
    names: body.map((c) => c.name).join(','),
  });
}

main().catch((error) => {
  logger.error('command registration failed', { error });
  process.exit(1);
});
