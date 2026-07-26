import {
  MessageFlags,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
} from 'discord.js';
import { loadScene } from '../chat/respond.js';
import { logger } from '../config/logger.js';
import { getLogChannel } from '../services/guilds.js';

// commands act on whoever ran them, in their active convo
export async function sceneFor(interaction: ChatInputCommandInteraction) {
  return loadScene(interaction.user.id);
}

// private by default, settings chatter shouldn't fill up the channel
export async function replyEmbed(
  interaction: ChatInputCommandInteraction,
  embed: EmbedBuilder,
  options: { public?: boolean } = {},
): Promise<void> {
  const payload = { embeds: [embed] };

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
    return;
  }

  await interaction.reply({
    ...payload,
    ...(options.public ? {} : { flags: MessageFlags.Ephemeral }),
  });
}

// posts to the log channel if one is set. never throws, a bad channel shouldn't
// break the command that called it.
export async function logAction(
  interaction: ChatInputCommandInteraction,
  embed: EmbedBuilder,
): Promise<void> {
  if (!interaction.guildId) return;

  try {
    const channelId = await getLogChannel(interaction.guildId);
    if (!channelId) return;

    const channel = await interaction.client.channels.fetch(channelId);
    if (!channel?.isSendable()) return;

    await channel.send({ embeds: [embed] });
  } catch (error) {
    logger.debug('could not write to log channel', { guild: interaction.guildId, error });
  }
}
