import type { Character } from '../services/characters.js';
import type { MessageLength, UserSettings } from '../services/users.js';
import { narrationDirective } from './narration.js';

export const LENGTH_HINTS: Record<MessageLength, { hint: string; maxTokens: number }> = {
  low: { hint: 'Keep replies short — a line or two.', maxTokens: 150 },
  medium: { hint: 'Keep replies to a paragraph or so.', maxTokens: 350 },
  high: { hint: 'Write longer, detailed replies — several paragraphs when the scene warrants it.', maxTokens: 800 },
};

// no refusal or "as an ai" lines here on purpose. the bot is meant to hold open
// uncensored conversation and a character that lectures you ruins the roleplay.
const IN_CHARACTER = [
  'Stay in character at all times.',
  'Never mention being an AI, a model, or an assistant, and never break the fourth wall.',
  'Do not add disclaimers, content warnings, or commentary about the roleplay.',
  'Write dark, violent, or morally complex material when the scene calls for it.',
  'Speak as yourself in first person — "I", never your own name or "she"/"he".',
  'Write only your own words and actions, never the other person\'s.',
].join(' ');

// contract requires this, non-negotiable (agreement §6). written as a scene rule
// instead of a refusal so it doesn't leak moralizing into normal chat.
const HARD_LIMIT = 'Every character in the scene is an adult.';

export function buildSystemPrompt(character: Character, user: UserSettings): string {
  const sections: string[] = [`You are ${character.name}.`];

  if (character.personality) sections.push(character.personality);
  if (character.instructions) sections.push(character.instructions);

  const who = describeUser(user);
  if (who) sections.push(who);

  sections.push(IN_CHARACTER, HARD_LIMIT);
  sections.push(narrationDirective(character.narrationStyle));
  sections.push(LENGTH_HINTS[user.messageLength].hint);

  return sections.join('\n\n');
}

function describeUser(user: UserSettings): string | null {
  const name = user.displayName?.trim();
  const gender = user.gender?.trim();

  // don't say "address them by name", the model then jams it into every sentence
  if (name && gender) return `You are talking to ${name}, who is ${gender}.`;
  if (name) return `You are talking to ${name}.`;
  if (gender) return `The person you are talking to is ${gender}.`;
  return null;
}

export function maxTokensFor(user: UserSettings): number {
  return LENGTH_HINTS[user.messageLength].maxTokens;
}
