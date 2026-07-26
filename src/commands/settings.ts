import { SlashCommandBuilder } from 'discord.js';
import { characterCard, settingChanged } from '../discord/embeds.js';
import { NARRATION_STYLES } from '../prompt/narration.js';
import { updateCharacter } from '../services/characters.js';
import { getUser, MESSAGE_LENGTHS, updateUser } from '../services/users.js';
import { replyEmbed, sceneFor } from './helpers.js';
import type { Command } from './types.js';

export const myname: Command = {
  data: new SlashCommandBuilder()
    .setName('myname')
    .setDescription('Set the name the character calls you')
    .addStringOption((o) =>
      o.setName('name').setDescription('What you want to be called').setRequired(true).setMaxLength(80),
    )
    .toJSON(),

  async execute(interaction) {
    const previous = await getUser(interaction.user.id);
    const name = interaction.options.getString('name', true).trim();

    await updateUser(interaction.user.id, { displayName: name });
    await replyEmbed(
      interaction,
      settingChanged('Your name', previous?.displayName, name, interaction.user),
    );
  },
};

export const gender: Command = {
  data: new SlashCommandBuilder()
    .setName('gender')
    .setDescription('Set how the character refers to you')
    .addStringOption((o) =>
      o
        .setName('gender')
        .setDescription('For example: male, female, nonbinary')
        .setRequired(true)
        .setMaxLength(40),
    )
    .toJSON(),

  async execute(interaction) {
    const previous = await getUser(interaction.user.id);
    const value = interaction.options.getString('gender', true).trim();

    await updateUser(interaction.user.id, { gender: value });
    await replyEmbed(
      interaction,
      settingChanged('Your gender', previous?.gender, value, interaction.user),
    );
  },
};

export const messagelength: Command = {
  data: new SlashCommandBuilder()
    .setName('messagelength')
    .setDescription('How long the character replies should be')
    .addStringOption((o) =>
      o
        .setName('length')
        .setDescription('low, medium or high')
        .setRequired(true)
        .addChoices(
          { name: 'low — a line or two', value: 'low' },
          { name: 'medium — a paragraph', value: 'medium' },
          { name: 'high — several paragraphs', value: 'high' },
        ),
    )
    .toJSON(),

  async execute(interaction) {
    const previous = await getUser(interaction.user.id);
    const length = interaction.options.getString('length', true);

    if (!MESSAGE_LENGTHS.includes(length as (typeof MESSAGE_LENGTHS)[number])) return;

    await updateUser(interaction.user.id, { messageLength: length });
    await replyEmbed(
      interaction,
      settingChanged('Reply length', previous?.messageLength, length, interaction.user),
    );
  },
};

export const charactername: Command = {
  data: new SlashCommandBuilder()
    .setName('charactername')
    .setDescription("Rename the character you're talking to")
    .addStringOption((o) =>
      o.setName('name').setDescription('New name').setRequired(true).setMaxLength(80),
    )
    .toJSON(),

  async execute(interaction) {
    const scene = await sceneFor(interaction);
    const name = interaction.options.getString('name', true).trim();

    await updateCharacter(scene.character.id, { name });
    await replyEmbed(
      interaction,
      settingChanged('Character name', scene.character.name, name, interaction.user),
    );
  },
};

export const personality: Command = {
  data: new SlashCommandBuilder()
    .setName('personality')
    .setDescription("Change the character's personality")
    .addStringOption((o) =>
      o
        .setName('text')
        .setDescription('How the character behaves, speaks and thinks')
        .setRequired(true)
        .setMaxLength(2000),
    )
    .addStringOption((o) =>
      o
        .setName('narration')
        .setDescription('How actions and thoughts are written')
        .addChoices(
          { name: 'italics — *she looks up* "hello!"', value: 'italics' },
          { name: 'plain — no asterisks', value: 'plain' },
        ),
    )
    .toJSON(),

  async execute(interaction) {
    const scene = await sceneFor(interaction);
    const text = interaction.options.getString('text', true).trim();
    const narration = interaction.options.getString('narration');

    const style = NARRATION_STYLES.find((s) => s === narration);
    const patch = style ? { personality: text, narrationStyle: style } : { personality: text };

    const updated = await updateCharacter(scene.character.id, patch);

    await replyEmbed(
      interaction,
      characterCard(updated, scene.user, {
        title: `${updated.name} updated`,
        author: interaction.user,
      }),
    );
  },
};

export const instructions: Command = {
  data: new SlashCommandBuilder()
    .setName('instructions')
    .setDescription('Set extra behaviour rules for the character')
    .addStringOption((o) =>
      o
        .setName('text')
        .setDescription('Rules the character should always follow')
        .setRequired(true)
        .setMaxLength(2000),
    )
    .toJSON(),

  async execute(interaction) {
    const scene = await sceneFor(interaction);
    const text = interaction.options.getString('text', true).trim();

    const updated = await updateCharacter(scene.character.id, { instructions: text });

    await replyEmbed(
      interaction,
      characterCard(updated, scene.user, {
        title: `${updated.name} updated`,
        author: interaction.user,
      }),
    );
  },
};

export const character: Command = {
  data: new SlashCommandBuilder()
    .setName('character')
    .setDescription('Show the character you are currently talking to')
    .toJSON(),

  async execute(interaction) {
    const scene = await sceneFor(interaction);
    const { countMessages } = await import('../services/messages.js');

    await replyEmbed(
      interaction,
      characterCard(scene.character, scene.user, {
        author: interaction.user,
        messageCount: await countMessages(scene.conversationId),
      }),
    );
  },
};
