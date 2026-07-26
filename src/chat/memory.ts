import { logger } from '../config/logger.js';
import { getProvider } from '../llm/together.js';
import type { ChatMessage } from '../llm/provider.js';
import type { Character } from '../services/characters.js';
import { getMemory, saveSummary } from '../services/memory.js';
import type { Message } from '../services/messages.js';

const SUMMARY_MAX_TOKENS = 400;

const INSTRUCTION = [
  'You are maintaining a memory file for a roleplay conversation.',
  'Rewrite the notes below into a single compact summary the character can use to stay consistent.',
  'Keep: names, facts about the user, relationship state, promises made, unresolved threads, and where the scene left off.',
  'Drop: pleasantries, repetition, and anything already implied.',
  'Write plain third-person notes, not dialogue and not roleplay. Under 200 words.',
  'Output only the summary.',
].join(' ');

function transcript(messages: Message[], character: Character): string {
  return messages
    .map((m) => `${m.role === 'user' ? 'User' : character.name}: ${m.content}`)
    .join('\n');
}

// rolls messages that fell out of the context window into the summary
export async function summarizeDropped(
  conversationId: string,
  character: Character,
  dropped: Message[],
): Promise<string | null> {
  if (!dropped.length) return null;

  const existing = await getMemory(conversationId);
  const watermark = BigInt(existing?.summarizedThroughSeq ?? '0');

  // don't summarize the same turns twice
  const fresh = dropped.filter((m) => BigInt(m.seq) > watermark);
  if (!fresh.length) return null;

  const parts: string[] = [];
  if (existing?.summary?.trim()) parts.push(`Existing summary:\n${existing.summary.trim()}`);
  parts.push(`New events:\n${transcript(fresh, character)}`);

  const messages: ChatMessage[] = [
    { role: 'system', content: INSTRUCTION },
    { role: 'user', content: parts.join('\n\n') },
  ];

  const summary = (await getProvider().chat(messages, { maxTokens: SUMMARY_MAX_TOKENS, temperature: 0.3 })).trim();
  if (!summary) return null;

  const highest = fresh.reduce((max, m) => (BigInt(m.seq) > BigInt(max) ? m.seq : max), fresh[0]!.seq);
  await saveSummary(conversationId, summary, highest);

  logger.info('memory updated', {
    conversation: conversationId,
    folded: fresh.length,
    through: highest,
    chars: summary.length,
  });

  return summary;
}

// runs after the user already has their reply so it doesn't slow the turn down.
// tests await this so the work is deterministic.
const pending = new Set<Promise<unknown>>();

export function scheduleSummary(
  conversationId: string,
  character: Character,
  dropped: Message[],
): void {
  if (!dropped.length) return;

  const work = summarizeDropped(conversationId, character, dropped)
    .catch((error) => logger.error('memory update failed', { conversation: conversationId, error }))
    .finally(() => pending.delete(work));

  pending.add(work);
}

export async function memoryWorkSettled(): Promise<void> {
  await Promise.allSettled([...pending]);
}
