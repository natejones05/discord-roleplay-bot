import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { failure, info, success } from '../discord/embeds.js';
import { getLogChannel, setLogChannel } from '../services/guilds.js';
import { replyEmbed } from './helpers.js';
import type { Command } from './types.js';

export const setlogchannel: Command = {
  data: new SlashCommandBuilder()
    .setName('setlogchannel')
    .setDescription('Send action confirmations to a channel instead of cluttering the chat')
    .addChannelOption((o) =>
      o
        .setName('channel')
        .setDescription('Leave empty to turn logging off')
        .addChannelTypes(ChannelType.GuildText),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .toJSON(),

  async execute(interaction) {
    if (!interaction.guildId) {
      await replyEmbed(interaction, failure('This only works inside a server.'));
      return;
    }

    const channel = interaction.options.getChannel('channel');

    if (!channel) {
      const current = await getLogChannel(interaction.guildId);
      await setLogChannel(interaction.guildId, null);

      await replyEmbed(
        interaction,
        current
          ? success({
              title: 'Logging turned off',
              description: 'Action confirmations will be shown only to whoever ran the command.',
            })
          : info({ title: 'Logging was already off' }),
      );
      return;
    }

    const resolved = await interaction.client.channels.fetch(channel.id).catch(() => null);
    if (!resolved?.isSendable()) {
      await replyEmbed(
        interaction,
        failure(`I can't post in <#${channel.id}>. Give me Send Messages and Embed Links there.`),
      );
      return;
    }

    await setLogChannel(interaction.guildId, channel.id);

    await replyEmbed(
      interaction,
      success({
        title: 'Log channel set',
        description: `Edits, deletions, wipes and imports will be recorded in <#${channel.id}>.`,
        author: interaction.user,
      }),
    );

    await resolved.send({
      embeds: [
        info({
          title: 'Logging enabled',
          description: 'Action confirmations from the roleplay bot will appear here.',
        }),
      ],
    });
  },
};
