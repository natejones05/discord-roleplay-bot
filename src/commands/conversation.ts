import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { respond } from '../chat/respond.js';
import { logger } from '../config/logger.js';
import { danger, failure, info, success, truncate } from '../discord/embeds.js';
import { splitForDiscord } from '../discord/reply.js';
import { clearMemory } from '../services/memory.js';
import {
  appendMessage,
  clearHistory,
  countMessages,
  deleteMessages,
  deleteRecentAssistantTurns,
  lastMessage,
  updateContent,
} from '../services/messages.js';
import { logAction, replyEmbed, sceneFor } from './helpers.js';
import type { Command } from './types.js';

// roleplay goes out as plain text, an embed around dialogue kills the immersion
async function sendAsCharacter(
  interaction: { editReply: (c: string) => Promise<unknown>; channel: unknown },
  text: string,
): Promise<void> {
  const [first, ...rest] = splitForDiscord(text);
  await interaction.editReply(first ?? '…');

  const channel = interaction.channel as { isSendable?: () => boolean; send?: (c: string) => Promise<unknown> } | null;
  for (const chunk of rest) {
    if (channel?.isSendable?.()) await channel.send?.(chunk);
  }
}

export const continueCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('continue')
    .setDescription('Have the character write another message on its own')
    .toJSON(),

  async execute(interaction) {
    await interaction.deferReply();

    const scene = await sceneFor(interaction);
    const previous = await lastMessage(scene.conversationId);

    if (!previous) {
      await interaction.editReply({
        embeds: [failure('There is nothing to continue yet — say something first.')],
      });
      return;
    }

    const result = await respond(interaction.user.id);
    await sendAsCharacter(interaction, result.reply);
  },
};

export const typeforchar: Command = {
  data: new SlashCommandBuilder()
    .setName('typeforchar')
    .setDescription('Write a line as the character')
    .addStringOption((o) =>
      o.setName('text').setDescription('What the character says').setRequired(true).setMaxLength(2000),
    )
    .addBooleanOption((o) =>
      o.setName('continue').setDescription('Have the character keep going afterwards'),
    )
    .toJSON(),

  async execute(interaction) {
    await interaction.deferReply();

    const scene = await sceneFor(interaction);
    const text = interaction.options.getString('text', true).trim();

    await appendMessage({ conversationId: scene.conversationId, role: 'assistant', content: text });
    await interaction.editReply(text);

    if (interaction.options.getBoolean('continue')) {
      const result = await respond(interaction.user.id);
      const channel = interaction.channel;

      for (const chunk of splitForDiscord(result.reply)) {
        if (channel?.isSendable()) await channel.send(chunk);
      }
    }
  },
};

// drops the last reply and asks again off the same history, rewriting the original
// message. the command reply stays ephemeral or you'd see the new text twice.
async function regenerateLastReply(interaction: ChatInputCommandInteraction): Promise<void> {
  const scene = await sceneFor(interaction);
  const target = await lastMessage(scene.conversationId, 'assistant');

  if (!target) {
    await interaction.editReply({
      embeds: [failure(`${scene.character.name} hasn't said anything yet.`)],
    });
    return;
  }

  await deleteMessages([target.id]);
  const result = await respond(interaction.user.id);

  const replaced = await replaceInPlace(interaction, target.discordMessageId, result.reply);

  // old message we never saved an id for, so just post it
  if (!replaced && interaction.channel?.isSendable()) {
    for (const chunk of splitForDiscord(result.reply)) await interaction.channel.send(chunk);
  }

  await interaction.editReply('Refreshed.');

  await logAction(
    interaction,
    info({
      title: 'Message refreshed',
      description: `${scene.character.name} rewrote their last message.`,
      fields: [
        { name: 'Was', value: truncate(target.content, 400) },
        { name: 'Now', value: truncate(result.reply, 400) },
      ],
      author: interaction.user,
    }),
  );
}

export const refresh: Command = {
  data: new SlashCommandBuilder()
    .setName('refresh')
    .setDescription('Try again — the character rewrites its last message')
    .toJSON(),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await regenerateLastReply(interaction);
  },
};

export const editmessage: Command = {
  data: new SlashCommandBuilder()
    .setName('editmessage')
    .setDescription("Replace the character's last message, or leave empty to regenerate")
    .addStringOption((o) =>
      o.setName('text').setDescription('Replacement text. Leave empty to regenerate.').setMaxLength(2000),
    )
    .toJSON(),

  async execute(interaction) {
    const replacement = interaction.options.getString('text')?.trim();

    // regenerated text is roleplay so it belongs in the channel. a replace confirmation
    // is just bookkeeping, keep it private and send it to the log channel.
    if (!replacement) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await regenerateLastReply(interaction);
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const scene = await sceneFor(interaction);
    const target = await lastMessage(scene.conversationId, 'assistant');

    if (!target) {
      await interaction.editReply({
        embeds: [failure(`${scene.character.name} hasn't said anything yet.`)],
      });
      return;
    }

    await updateContent(target.id, replacement);
    await replaceInPlace(interaction, target.discordMessageId, replacement);

    const record = success({
      title: 'Message replaced',
      fields: [
        { name: 'Was', value: truncate(target.content, 400) },
        { name: 'Now', value: truncate(replacement, 400) },
      ],
      author: interaction.user,
    });

    await interaction.editReply({ embeds: [record] });
    await logAction(interaction, record);
  },
};

// rewrites the existing message. anything over 2000 chars spills into follow-ups
// instead of getting cut off. returns false if the original is gone.
async function replaceInPlace(
  interaction: ChatInputCommandInteraction,
  discordMessageId: string | null,
  content: string,
): Promise<boolean> {
  if (!discordMessageId) return false;

  try {
    const original = await interaction.channel?.messages.fetch(discordMessageId);
    if (!original) return false;

    const [first, ...rest] = splitForDiscord(content);
    await original.edit(first ?? '…');

    for (const chunk of rest) {
      if (interaction.channel?.isSendable()) await interaction.channel.send(chunk);
    }

    return true;
  } catch (error) {
    logger.debug('could not rewrite original message', { discordMessageId, error });
    return false;
  }
}

export const deletemessage: Command = {
  data: new SlashCommandBuilder()
    .setName('deletemessage')
    .setDescription('Remove the most recent exchanges')
    .addIntegerOption((o) =>
      o
        .setName('number')
        .setDescription("How many of the character's messages to remove")
        .setMinValue(1)
        .setMaxValue(50),
    )
    .toJSON(),

  async execute(interaction) {
    const scene = await sceneFor(interaction);
    const count = interaction.options.getInteger('number') ?? 1;

    const removed = await deleteRecentAssistantTurns(scene.conversationId, count);

    if (!removed.length) {
      await replyEmbed(interaction, failure('There is nothing to delete.'));
      return;
    }

    await deleteFromDiscord(interaction, removed);

    const assistantCount = removed.filter((m) => m.role === 'assistant').length;
    const remaining = await countMessages(scene.conversationId);

    const record = danger({
      title: 'History rewound',
      description:
        assistantCount < count
          ? `Only ${assistantCount} of ${scene.character.name}'s messages existed, so that's what was removed.`
          : `Rolled back the last ${assistantCount} exchange${assistantCount === 1 ? '' : 's'}.`,
      fields: [
        { name: 'Removed', value: String(removed.length), inline: true },
        { name: 'Remaining', value: String(remaining), inline: true },
      ],
      author: interaction.user,
    });

    await replyEmbed(interaction, record);
    await logAction(interaction, record);
  },
};

async function deleteFromDiscord(
  interaction: { channel: unknown },
  removed: { discordMessageId: string | null }[],
): Promise<void> {
  const channel = interaction.channel as {
    messages?: { fetch: (id: string) => Promise<{ delete: () => Promise<unknown> }> };
  } | null;

  for (const message of removed) {
    if (!message.discordMessageId) continue;
    try {
      const sent = await channel?.messages?.fetch(message.discordMessageId);
      await sent?.delete();
    } catch (error) {
      logger.debug('could not delete discord message', { id: message.discordMessageId, error });
    }
  }
}

export const forgetchat: Command = {
  data: new SlashCommandBuilder()
    .setName('forgetchat')
    .setDescription('Wipe this conversation history and memory')
    .toJSON(),

  async execute(interaction) {
    const scene = await sceneFor(interaction);
    const total = await countMessages(scene.conversationId);

    if (!total) {
      await replyEmbed(interaction, failure('This conversation is already empty.'));
      return;
    }

    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('forget-yes').setLabel('Wipe it').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('forget-no').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    );

    const prompt = await interaction.reply({
      embeds: [
        danger({
          title: 'Wipe this conversation?',
          description: `${scene.character.name} will forget everything said so far. This cannot be undone.`,
          fields: [{ name: 'Messages to delete', value: String(total), inline: true }],
          footer: 'Expires in 30 seconds',
          author: interaction.user,
        }),
      ],
      components: [buttons],
      flags: MessageFlags.Ephemeral,
      withResponse: true,
    });

    try {
      const choice = await prompt.resource!.message!.awaitMessageComponent({
        componentType: ComponentType.Button,
        time: 30_000,
      });

      if (choice.customId !== 'forget-yes') {
        await choice.update({
          embeds: [info({ title: 'Cancelled', description: 'Nothing was deleted.' })],
          components: [],
        });
        return;
      }

      const removed = await clearHistory(scene.conversationId);
      await clearMemory(scene.conversationId);

      const record = success({
        title: 'Conversation wiped',
        description: `${scene.character.name} remembers nothing.`,
        fields: [{ name: 'Messages deleted', value: String(removed), inline: true }],
        author: interaction.user,
      });

      await choice.update({ embeds: [record], components: [] });
      await logAction(interaction, record);
    } catch {
      await interaction.editReply({
        embeds: [info({ title: 'Timed out', description: 'Nothing was deleted.' })],
        components: [],
      });
    }
  },
};
