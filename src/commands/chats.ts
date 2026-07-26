import {
  ActionRowBuilder,
  ComponentType,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import { DEFAULT_CHARACTER } from '../config/defaults.js';
import { characterCard, failure, info, success, truncate } from '../discord/embeds.js';
import { cloneFromPreset, createCharacter, getCharacter, listPresets } from '../services/characters.js';
import {
  createConversation,
  deleteConversation,
  getActive,
  listConversations,
  setActive,
} from '../services/conversations.js';
import { countMessages } from '../services/messages.js';
import { ensureUser } from '../services/users.js';
import { replyEmbed, sceneFor } from './helpers.js';
import type { Command } from './types.js';

// discord maxes out select menus at 25
const MENU_LIMIT = 25;

export const newchat: Command = {
  data: new SlashCommandBuilder()
    .setName('newchat')
    .setDescription('Start a fresh conversation with a new character')
    .addStringOption((o) =>
      o.setName('name').setDescription("The character's name").setMaxLength(80),
    )
    .addStringOption((o) =>
      o.setName('personality').setDescription('How they behave').setMaxLength(2000),
    )
    .toJSON(),

  async execute(interaction) {
    const user = await ensureUser(interaction.user.id);
    const name = interaction.options.getString('name')?.trim() || DEFAULT_CHARACTER.name;
    const personality = interaction.options.getString('personality')?.trim();

    const character = await createCharacter({
      ownerUserId: interaction.user.id,
      name,
      personality: personality ?? DEFAULT_CHARACTER.personality,
      instructions: DEFAULT_CHARACTER.instructions,
    });

    await createConversation({
      userId: interaction.user.id,
      characterId: character.id,
      title: name,
    });

    await replyEmbed(
      interaction,
      characterCard(character, user, {
        title: `Now talking to ${character.name}`,
        author: interaction.user,
        messageCount: 0,
      }),
    );
  },
};

export const chats: Command = {
  data: new SlashCommandBuilder()
    .setName('chats')
    .setDescription('Switch between your saved conversations')
    .toJSON(),

  async execute(interaction) {
    const conversations = await listConversations(interaction.user.id);

    if (conversations.length <= 1) {
      await replyEmbed(
        interaction,
        info({
          title: 'Only one conversation',
          description: 'Use `/newchat` to start another, then come back here to switch between them.',
        }),
      );
      return;
    }

    const shown = conversations.slice(0, MENU_LIMIT);
    const characters = await Promise.all(shown.map((c) => getCharacter(c.characterId)));
    const counts = await Promise.all(shown.map((c) => countMessages(c.id)));

    const menu = new StringSelectMenuBuilder()
      .setCustomId('chat-switch')
      .setPlaceholder('Pick a conversation')
      .addOptions(
        shown.map((conversation, i) => ({
          label: truncate(characters[i]?.name ?? conversation.title ?? 'Untitled', 100),
          description: truncate(
            `${counts[i]} message${counts[i] === 1 ? '' : 's'}${conversation.isActive ? ' · current' : ''}`,
            100,
          ),
          value: conversation.id,
          default: conversation.isActive,
        })),
      );

    const prompt = await interaction.reply({
      embeds: [
        info({
          title: 'Your conversations',
          description:
            conversations.length > MENU_LIMIT
              ? `Showing the ${MENU_LIMIT} most recent of ${conversations.length}.`
              : 'Each keeps its own character and history.',
          author: interaction.user,
        }),
      ],
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
      flags: MessageFlags.Ephemeral,
      withResponse: true,
    });

    try {
      const choice = await prompt.resource!.message!.awaitMessageComponent({
        componentType: ComponentType.StringSelect,
        time: 60_000,
      });

      const conversation = await setActive(interaction.user.id, choice.values[0]!);
      const character = await getCharacter(conversation.characterId);
      const user = await ensureUser(interaction.user.id);

      await choice.update({
        embeds: [
          character
            ? characterCard(character, user, {
                title: `Switched to ${character.name}`,
                author: interaction.user,
                messageCount: await countMessages(conversation.id),
              })
            : success({ title: 'Switched' }),
        ],
        components: [],
      });
    } catch {
      await interaction.editReply({
        embeds: [info({ title: 'Timed out', description: 'Nothing changed.' })],
        components: [],
      });
    }
  },
};

export const savepreset: Command = {
  data: new SlashCommandBuilder()
    .setName('savepreset')
    .setDescription('Save the current character as a reusable preset')
    .addStringOption((o) =>
      o.setName('name').setDescription('Name for the preset').setMaxLength(80),
    )
    .toJSON(),

  async execute(interaction) {
    const scene = await sceneFor(interaction);
    const name = interaction.options.getString('name')?.trim() || scene.character.name;

    // save a copy, otherwise editing the live character would change the template
    const preset = await createCharacter({
      ownerUserId: interaction.user.id,
      name,
      personality: scene.character.personality,
      instructions: scene.character.instructions,
      narrationStyle: scene.character.narrationStyle,
      isPreset: true,
    });

    await replyEmbed(
      interaction,
      characterCard(preset, scene.user, {
        title: `Preset saved: ${preset.name}`,
        author: interaction.user,
      }),
    );
  },
};

export const presets: Command = {
  data: new SlashCommandBuilder()
    .setName('presets')
    .setDescription('Start a conversation from one of your saved presets')
    .toJSON(),

  async execute(interaction) {
    const saved = await listPresets(interaction.user.id);

    if (!saved.length) {
      await replyEmbed(
        interaction,
        info({
          title: 'No presets yet',
          description: 'Set up a character you like, then run `/savepreset` to keep it for later.',
        }),
      );
      return;
    }

    const shown = saved.slice(0, MENU_LIMIT);

    const menu = new StringSelectMenuBuilder()
      .setCustomId('preset-pick')
      .setPlaceholder('Pick a preset')
      .addOptions(
        shown.map((preset) => ({
          label: truncate(preset.name, 100),
          description: truncate(preset.personality ?? 'No personality set', 100),
          value: preset.id,
        })),
      );

    const prompt = await interaction.reply({
      embeds: [
        info({
          title: 'Your presets',
          description: 'Starting one creates a fresh conversation — the preset itself stays untouched.',
          author: interaction.user,
        }),
      ],
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
      flags: MessageFlags.Ephemeral,
      withResponse: true,
    });

    try {
      const choice = await prompt.resource!.message!.awaitMessageComponent({
        componentType: ComponentType.StringSelect,
        time: 60_000,
      });

      const character = await cloneFromPreset(choice.values[0]!, interaction.user.id);
      await createConversation({
        userId: interaction.user.id,
        characterId: character.id,
        title: character.name,
      });

      const user = await ensureUser(interaction.user.id);

      await choice.update({
        embeds: [
          characterCard(character, user, {
            title: `Now talking to ${character.name}`,
            author: interaction.user,
            messageCount: 0,
          }),
        ],
        components: [],
      });
    } catch {
      await interaction.editReply({
        embeds: [info({ title: 'Timed out', description: 'Nothing was started.' })],
        components: [],
      });
    }
  },
};

export const deletechat: Command = {
  data: new SlashCommandBuilder()
    .setName('deletechat')
    .setDescription('Delete the current conversation and its history')
    .toJSON(),

  async execute(interaction) {
    const active = await getActive(interaction.user.id);

    if (!active) {
      await replyEmbed(interaction, failure('You have no active conversation.'));
      return;
    }

    const character = await getCharacter(active.characterId);
    const removed = await countMessages(active.id);

    await deleteConversation(active.id);

    // don't leave them with nothing to talk to
    const remaining = await listConversations(interaction.user.id);
    if (remaining[0]) await setActive(interaction.user.id, remaining[0].id);

    const next = remaining[0] ? await getCharacter(remaining[0].characterId) : null;

    await replyEmbed(
      interaction,
      success({
        title: `Deleted ${character?.name ?? 'conversation'}`,
        description: next
          ? `You're now talking to **${next.name}**.`
          : 'Your next message will start a fresh conversation.',
        fields: [{ name: 'Messages removed', value: String(removed), inline: true }],
        author: interaction.user,
      }),
    );
  },
};
