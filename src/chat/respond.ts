import { RECENT_MESSAGE_WINDOW } from '../config/defaults.js';
import { runtimeEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getProvider } from '../llm/together.js';
import { buildContext } from '../prompt/context.js';
import { maxTokensFor } from '../prompt/system.js';
import { getCharacter } from '../services/characters.js';
import { ensureActive } from '../services/conversations.js';
import { getMemory } from '../services/memory.js';
import { appendMessage, messagesSince } from '../services/messages.js';
import { ensureUser, type UserSettings } from '../services/users.js';
import type { Character } from '../services/characters.js';
import { formatReply } from './format.js';
import { scheduleSummary } from './memory.js';

export interface RespondResult {
  reply: string;
  conversationId: string;
  character: Character;
  // db row id, so the caller can attach the discord message id to it
  assistantMessageId: string;
}

interface Scene {
  user: UserSettings;
  character: Character;
  conversationId: string;
}

// loads or creates what a turn needs: settings, active convo, character
export async function loadScene(discordUserId: string): Promise<Scene> {
  const user = await ensureUser(discordUserId);
  const conversation = await ensureActive(discordUserId);
  const character = await getCharacter(conversation.characterId);

  if (!character) throw new Error(`conversation ${conversation.id} points at a missing character`);

  return { user, character, conversationId: conversation.id };
}

async function buildPrompt(scene: Scene) {
  const memory = await getMemory(scene.conversationId);

  // window is everything not summarized yet. a fixed "last N" would let old turns
  // fall out of context without ever getting summarized.
  const unsummarized = await messagesSince(scene.conversationId, memory?.summarizedThroughSeq ?? '0');

  // cap it so a big backlog can't build a huge prompt. the rest gets summarized.
  const window = unsummarized.slice(-RECENT_MESSAGE_WINDOW);
  const overflow = unsummarized.slice(0, unsummarized.length - window.length);

  const maxTokens = maxTokensFor(scene.user);

  const context = buildContext({
    character: scene.character,
    user: scene.user,
    summary: memory?.summary ?? null,
    history: window,
    budget: runtimeEnv().contextTokenBudget,
    reserveForReply: maxTokens,
  });

  return {
    maxTokens,
    context: { ...context, dropped: [...overflow, ...context.dropped] },
  };
}

// one turn: save what the user said, ask the model, save the reply.
// no userText means /continue, character just speaks again.
export async function respond(discordUserId: string, userText?: string): Promise<RespondResult> {
  const scene = await loadScene(discordUserId);

  if (userText?.trim()) {
    await appendMessage({
      conversationId: scene.conversationId,
      role: 'user',
      content: userText.trim(),
    });
  }

  const { context, maxTokens } = await buildPrompt(scene);

  logger.debug('context built', {
    conversation: scene.conversationId,
    messages: context.messages.length,
    tokens: context.estimatedTokens,
    dropped: context.dropped.length,
  });

  const raw = await getProvider().chat(context.messages, { maxTokens });
  const reply = formatReply(raw, scene.character.narrationStyle);

  if (!reply) throw new Error('model returned an empty reply');

  const stored = await appendMessage({
    conversationId: scene.conversationId,
    role: 'assistant',
    content: reply,
  });

  scheduleSummary(scene.conversationId, scene.character, context.dropped);

  return {
    reply,
    conversationId: scene.conversationId,
    character: scene.character,
    assistantMessageId: stored.id,
  };
}

// same thing but streamed. caller does the rendering and hands back the final text,
// keeps discord stuff out of here.
export async function respondStreaming(
  discordUserId: string,
  userText: string | undefined,
  render: (chunks: AsyncIterable<string>) => Promise<string>,
): Promise<RespondResult> {
  const scene = await loadScene(discordUserId);

  if (userText?.trim()) {
    await appendMessage({
      conversationId: scene.conversationId,
      role: 'user',
      content: userText.trim(),
    });
  }

  const { context, maxTokens } = await buildPrompt(scene);

  const raw = await render(getProvider().streamChat(context.messages, { maxTokens }));
  const reply = formatReply(raw, scene.character.narrationStyle);

  if (!reply) throw new Error('model returned an empty reply');

  const stored = await appendMessage({
    conversationId: scene.conversationId,
    role: 'assistant',
    content: reply,
  });

  scheduleSummary(scene.conversationId, scene.character, context.dropped);

  return {
    reply,
    conversationId: scene.conversationId,
    character: scene.character,
    assistantMessageId: stored.id,
  };
}
