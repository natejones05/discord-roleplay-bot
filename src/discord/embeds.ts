import { EmbedBuilder, type APIEmbedField, type User } from 'discord.js';
import type { Character } from '../services/characters.js';
import type { UserSettings } from '../services/users.js';

// one palette everywhere so the commands all look like the same bot
export const COLORS = {
  primary: 0x8b5cf6,
  success: 0x22c55e,
  danger: 0xef4444,
  warning: 0xf59e0b,
  info: 0x38bdf8,
  muted: 0x4b5563,
} as const;

const FIELD_LIMIT = 1024;
const DESCRIPTION_LIMIT = 4096;

export function truncate(text: string, limit = FIELD_LIMIT): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1).trimEnd()}…`;
}

// inline `code` squashes newlines onto one line so multi-line text needs a fenced
// block. backticks in the text would close the span early.
export function code(text: string, limit = 900): string {
  const safe = truncate(text.replace(/`/g, 'ˋ'), limit);
  return safe.includes('\n') ? `\`\`\`\n${safe}\n\`\`\`` : `\`${safe}\``;
}

interface BaseOptions {
  title?: string;
  description?: string;
  fields?: APIEmbedField[];
  footer?: string;
  thumbnail?: string;
  author?: User;
}

function base(color: number, options: BaseOptions): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(color).setTimestamp();

  if (options.title) embed.setTitle(options.title);
  if (options.description) embed.setDescription(truncate(options.description, DESCRIPTION_LIMIT));
  if (options.fields?.length) embed.addFields(options.fields);
  if (options.thumbnail) embed.setThumbnail(options.thumbnail);

  if (options.author) {
    embed.setAuthor({
      name: options.author.displayName ?? options.author.username,
      iconURL: options.author.displayAvatarURL({ size: 64 }),
    });
  }

  if (options.footer) embed.setFooter({ text: options.footer });

  return embed;
}

export const success = (options: BaseOptions): EmbedBuilder => base(COLORS.success, options);
export const info = (options: BaseOptions): EmbedBuilder => base(COLORS.primary, options);
export const warning = (options: BaseOptions): EmbedBuilder => base(COLORS.warning, options);
export const danger = (options: BaseOptions): EmbedBuilder => base(COLORS.danger, options);

export function failure(message: string): EmbedBuilder {
  return base(COLORS.danger, { title: 'That didn’t work', description: message });
}

// before/after reads better than just saying it worked
export function settingChanged(
  label: string,
  from: string | null | undefined,
  to: string,
  author?: User,
): EmbedBuilder {
  const previous = from?.trim() ? code(from, 400) : '_not set_';
  const next = code(to, 400);

  // code blocks look bad squeezed into half-width columns
  const inline = !previous.includes('\n') && !next.includes('\n');

  return base(COLORS.success, {
    title: `${label} updated`,
    fields: [
      { name: 'Before', value: previous, inline },
      { name: 'After', value: next, inline },
    ],
    ...(author ? { author } : {}),
  });
}

const NARRATION_LABEL: Record<string, string> = {
  italics: '*Actions in italics*, "speech in quotes"',
  plain: 'Plain prose, no markdown',
};

// character sheet, used by /personality, /charactername etc
export function characterCard(
  character: Character,
  user: UserSettings,
  options: { title?: string; author?: User; messageCount?: number } = {},
): EmbedBuilder {
  const fields: APIEmbedField[] = [
    {
      name: 'Personality',
      value: character.personality?.trim() ? truncate(character.personality) : '_none set_',
    },
  ];

  if (character.instructions?.trim()) {
    fields.push({ name: 'Instructions', value: truncate(character.instructions) });
  }

  fields.push(
    {
      name: 'Narration',
      value: NARRATION_LABEL[character.narrationStyle] ?? character.narrationStyle,
      inline: true,
    },
    { name: 'Reply length', value: user.messageLength, inline: true },
  );

  if (typeof options.messageCount === 'number') {
    fields.push({ name: 'Messages', value: String(options.messageCount), inline: true });
  }

  return base(COLORS.primary, {
    title: options.title ?? character.name,
    fields,
    footer: character.isPreset ? 'Preset' : `Talking as ${user.displayName ?? 'you'}`,
    ...(options.author ? { author: options.author } : {}),
  });
}
