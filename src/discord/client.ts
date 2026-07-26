import { Client, Events, GatewayIntentBits, MessageFlags, Partials } from 'discord.js';
import { discordEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { commandsByName } from '../commands/index.js';
import { registerChatHandler } from './chat.js';

export function createClient(): Client {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.DirectMessages,
      // privileged, turn it on under bot > privileged gateway intents
      GatewayIntentBits.MessageContent,
    ],
    // without this dms come in with an uncached channel and get dropped
    partials: [Partials.Channel],
  });

  client.once(Events.ClientReady, (ready) => {
    logger.info('logged in', { user: ready.user.tag, guilds: ready.guilds.cache.size });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    const command = commandsByName.get(interaction.commandName);
    if (!command) {
      logger.warn('unknown command', { name: interaction.commandName });
      return;
    }

    try {
      await command.execute(interaction);
    } catch (error) {
      logger.error('command failed', { name: interaction.commandName, error });

      const message = { content: 'Something went wrong running that.', flags: MessageFlags.Ephemeral } as const;
      if (interaction.deferred || interaction.replied) await interaction.followUp(message).catch(() => undefined);
      else await interaction.reply(message).catch(() => undefined);
    }
  });

  client.on(Events.Error, (error) => logger.error('gateway error', { error }));

  registerChatHandler(client);

  return client;
}

export async function login(client: Client): Promise<void> {
  await client.login(discordEnv().token);
}
