import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { ImportError, parseExport, serialize } from '../chat/transfer.js';
import { failure, success, truncate } from '../discord/embeds.js';
import { createCharacter } from '../services/characters.js';
import { createConversation, getActive } from '../services/conversations.js';
import { appendMessage, recentMessages } from '../services/messages.js';
import { sceneFor } from './helpers.js';
import type { Command } from './types.js';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export const exportCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('export')
    .setDescription('Download this conversation as a file')
    .toJSON(),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const scene = await sceneFor(interaction);
    const conversation = await getActive(interaction.user.id);
    const messages = await recentMessages(scene.conversationId, 10_000);

    const payload = serialize(
      scene.character,
      messages,
      conversation?.title ?? null,
      new Date().toISOString(),
    );

    const json = JSON.stringify(payload, null, 2);
    const filename = `${scene.character.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-conversation.json`;

    await interaction.editReply({
      embeds: [
        success({
          title: 'Conversation exported',
          description: `Keep this file safe — \`/import\` restores the character and the whole history from it.`,
          fields: [
            { name: 'Character', value: scene.character.name, inline: true },
            { name: 'Messages', value: String(messages.length), inline: true },
            { name: 'Size', value: `${(json.length / 1024).toFixed(1)} KB`, inline: true },
          ],
          author: interaction.user,
        }),
      ],
      files: [new AttachmentBuilder(Buffer.from(json, 'utf8'), { name: filename })],
    });
  },
};

export const importCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('import')
    .setDescription('Load a previously exported conversation')
    .addAttachmentOption((o) =>
      o.setName('file').setDescription('A file from /export').setRequired(true),
    )
    .toJSON(),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const attachment = interaction.options.getAttachment('file', true);

    if (attachment.size > MAX_IMPORT_BYTES) {
      await interaction.editReply({
        embeds: [failure(`That file is ${(attachment.size / 1024 / 1024).toFixed(1)} MB — the limit is 2 MB.`)],
      });
      return;
    }

    let parsed;
    try {
      const response = await fetch(attachment.url);
      if (!response.ok) throw new ImportError(`could not download the file (${response.status})`);
      parsed = parseExport(await response.text());
    } catch (error) {
      const reason = error instanceof ImportError ? error.message : 'could not read that file';
      await interaction.editReply({ embeds: [failure(`Import failed: ${reason}.`)] });
      return;
    }

    const character = await createCharacter({
      ownerUserId: interaction.user.id,
      name: parsed.character.name,
      personality: parsed.character.personality,
      instructions: parsed.character.instructions,
      narrationStyle: parsed.character.narrationStyle === 'plain' ? 'plain' : 'italics',
    });

    const conversation = await createConversation({
      userId: interaction.user.id,
      characterId: character.id,
      title: parsed.title ?? `Imported ${parsed.character.name}`,
    });

    for (const message of parsed.messages) {
      await appendMessage({
        conversationId: conversation.id,
        role: message.role,
        content: message.content,
      });
    }

    await interaction.editReply({
      embeds: [
        success({
          title: 'Conversation imported',
          description: `**${character.name}** is now your active conversation.`,
          fields: [
            { name: 'Messages restored', value: String(parsed.messages.length), inline: true },
            {
              name: 'Personality',
              value: character.personality?.trim() ? truncate(character.personality, 300) : '_none_',
            },
          ],
          author: interaction.user,
        }),
      ],
    });
  },
};
