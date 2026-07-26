import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closePool, query } from '../db/pool.js';
import type { ChatMessage, ChatOptions, LLMProvider } from '../llm/provider.js';
import { setProvider } from '../llm/together.js';
import { createCharacter, type Character } from '../services/characters.js';
import { createConversation } from '../services/conversations.js';
import { getMemory, saveSummary } from '../services/memory.js';
import { appendMessage, type Message } from '../services/messages.js';
import { ensureUser } from '../services/users.js';
import { memoryWorkSettled, summarizeDropped } from './memory.js';
import { respond } from './respond.js';

const created: string[] = [];

class FakeProvider implements LLMProvider {
  readonly model = 'fake';
  calls: ChatMessage[][] = [];

  constructor(private readonly reply: string) {}

  async chat(messages: ChatMessage[], _opts?: ChatOptions): Promise<string> {
    this.calls.push(messages);
    return this.reply;
  }

  async *streamChat(messages: ChatMessage[]): AsyncIterable<string> {
    yield await this.chat(messages);
  }
}

async function testScene(): Promise<{ conversationId: string; character: Character; userId: string }> {
  const userId = `test-${process.hrtime.bigint()}`;
  created.push(userId);

  await ensureUser(userId);
  const character = await createCharacter({ ownerUserId: userId, name: 'Kade' });
  const conversation = await createConversation({ userId, characterId: character.id });

  return { conversationId: conversation.id, character, userId };
}

function fakeMessages(conversationId: string, seqs: number[]): Message[] {
  return seqs.map((seq) => ({
    id: `m${seq}`,
    conversationId,
    role: seq % 2 === 0 ? 'assistant' : 'user',
    content: `message ${seq}`,
    seq: String(seq),
    discordMessageId: null,
  }));
}

after(async () => {
  setProvider(undefined);
  if (created.length) {
    await query('delete from users where discord_user_id = any($1)', [created]);
  }
  await closePool();
});

describe('memory summarization', () => {
  it('writes a summary and records how far it got', async () => {
    setProvider(new FakeProvider('They met at the docks and argued about payment.'));
    const scene = await testScene();

    await summarizeDropped(scene.conversationId, scene.character, fakeMessages(scene.conversationId, [1, 2, 3, 4]));

    const memory = await getMemory(scene.conversationId);
    assert.equal(memory?.summary, 'They met at the docks and argued about payment.');
    assert.equal(memory?.summarizedThroughSeq, '4');
  });

  it('does nothing when there is nothing to fold in', async () => {
    setProvider(new FakeProvider('should not be called'));
    const scene = await testScene();

    assert.equal(await summarizeDropped(scene.conversationId, scene.character, []), null);
    assert.equal(await getMemory(scene.conversationId), null);
  });

  it('never summarizes the same messages twice', async () => {
    const provider = new FakeProvider('summary');
    setProvider(provider);
    const scene = await testScene();

    await saveSummary(scene.conversationId, 'already known', '4');
    const result = await summarizeDropped(
      scene.conversationId,
      scene.character,
      fakeMessages(scene.conversationId, [1, 2, 3, 4]),
    );

    assert.equal(result, null, 'everything was below the watermark');
    assert.equal(provider.calls.length, 0, 'the model should not be called at all');
  });

  it('folds only the messages past the watermark', async () => {
    const provider = new FakeProvider('updated summary');
    setProvider(provider);
    const scene = await testScene();

    await saveSummary(scene.conversationId, 'earlier events', '2');
    await summarizeDropped(
      scene.conversationId,
      scene.character,
      fakeMessages(scene.conversationId, [1, 2, 3, 4]),
    );

    const prompt = provider.calls[0]?.[1]?.content ?? '';

    assert.match(prompt, /earlier events/, 'existing summary should be carried forward');
    assert.match(prompt, /message 3/);
    assert.match(prompt, /message 4/);
    assert.doesNotMatch(prompt, /message 1/, 'already-summarized turns should not be resent');
    assert.equal((await getMemory(scene.conversationId))?.summarizedThroughSeq, '4');
  });

  it('names the character rather than labelling it "assistant"', async () => {
    const provider = new FakeProvider('summary');
    setProvider(provider);
    const scene = await testScene();

    await summarizeDropped(scene.conversationId, scene.character, fakeMessages(scene.conversationId, [1, 2]));

    assert.match(provider.calls[0]?.[1]?.content ?? '', /Kade: message 2/);
  });

  it('feeds the stored summary back into the next prompt', async () => {
    const provider = new FakeProvider('a reply');
    setProvider(provider);
    const scene = await testScene();

    await saveSummary(scene.conversationId, 'They robbed the caravan together.', '0');
    await appendMessage({ conversationId: scene.conversationId, role: 'user', content: 'still there?' });

    await respond(scene.userId, 'hello');
    await memoryWorkSettled();

    const system = provider.calls.at(-1)?.filter((m) => m.role === 'system') ?? [];
    assert.ok(
      system.some((m) => m.content.includes('robbed the caravan')),
      'summary should be part of the prompt',
    );
  });

  it('summarizes overflow after a long conversation without blocking the reply', async () => {
    setProvider(new FakeProvider('x'.repeat(200)));
    const scene = await testScene();

    // push way past the token budget so the builder has to drop turns
    for (let i = 0; i < 40; i++) {
      await appendMessage({
        conversationId: scene.conversationId,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: 'y'.repeat(1200),
      });
    }

    await respond(scene.userId, 'one more');
    await memoryWorkSettled();

    const memory = await getMemory(scene.conversationId);
    assert.ok(memory?.summary, 'a summary should exist after overflow');
    assert.ok(Number(memory?.summarizedThroughSeq ?? '0') > 0, 'watermark should advance');
  });
});
