import { SlashCommandBuilder, version as djsVersion } from 'discord.js';
import { llmEnv } from '../config/env.js';
import { query } from '../db/pool.js';
import { code, info } from '../discord/embeds.js';
import { replyEmbed } from './helpers.js';
import type { Command } from './types.js';

function uptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);

  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(seconds % 60)}s`;
}

export const ping: Command = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check that the bot and its database are responding')
    .toJSON(),

  async execute(interaction) {
    const started = performance.now();
    await query('select 1');
    const dbMs = Math.round(performance.now() - started);

    await replyEmbed(
      interaction,
      info({
        title: 'Status',
        fields: [
          { name: 'Gateway', value: `${interaction.client.ws.ping}ms`, inline: true },
          { name: 'Database', value: `${dbMs}ms`, inline: true },
          { name: 'Uptime', value: uptime(process.uptime()), inline: true },
          { name: 'Model', value: code(llmEnv().model) },
        ],
        footer: `discord.js v${djsVersion} · node ${process.version}`,
      }),
    );
  },
};
