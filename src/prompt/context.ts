import type { ChatMessage } from '../llm/provider.js';
import type { Character } from '../services/characters.js';
import type { Message } from '../services/messages.js';
import type { UserSettings } from '../services/users.js';
import { buildSystemPrompt } from './system.js';

// rough but fine for budgeting, about 4 chars per token in english prose.
// swapping in a real tokenizer later only touches this function.
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface ContextInput {
  character: Character;
  user: UserSettings;
  summary?: string | null;
  history: Message[];
  budget: number;
  // room to leave for the reply
  reserveForReply: number;
}

export interface BuiltContext {
  messages: ChatMessage[];
  // trimmed off the front, caller summarizes these
  dropped: Message[];
  estimatedTokens: number;
}

// system prompt and summary always stay. history gets trimmed from the oldest end
// until it fits, never splitting a message in half.
export function buildContext(input: ContextInput): BuiltContext {
  const system = buildSystemPrompt(input.character, input.user);

  const preamble: ChatMessage[] = [{ role: 'system', content: system }];
  if (input.summary?.trim()) {
    preamble.push({
      role: 'system',
      content: `Earlier in this conversation:\n${input.summary.trim()}`,
    });
  }

  const fixedCost = preamble.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  const available = input.budget - input.reserveForReply - fixedCost;

  const kept: Message[] = [];
  let running = 0;

  // go backwards so the newest turns survive
  for (let i = input.history.length - 1; i >= 0; i--) {
    const message = input.history[i];
    if (!message) continue;

    const cost = estimateTokens(message.content);
    if (running + cost > available) break;

    kept.unshift(message);
    running += cost;
  }

  const dropped = input.history.slice(0, input.history.length - kept.length);

  return {
    messages: [...preamble, ...kept.map((m) => ({ role: m.role, content: m.content }) as ChatMessage)],
    dropped,
    estimatedTokens: fixedCost + running,
  };
}
