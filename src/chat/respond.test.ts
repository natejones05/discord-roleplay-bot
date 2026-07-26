import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { DEFAULT_CHARACTER } from '../config/defaults.js';
import { closePool, query } from '../db/pool.js';
import type { ChatMessage, ChatOptions, LLMProvider } from '../llm/provider.js';
import { setProvider } from '../llm/together.js';
import { recentMessages } from '../services/messages.js';
import { updateUser } from '../services/users.js';
import { respond } from './respond.js';

const created: string[] = [];

function testUserId(): string {
  const id = `test-${process.hrtime.bigint()}`;
  created.push(id);
  return id;
}

// records what the model got asked so we can check the prompt
class FakeProvider implements LLMProvider {
  readonly model = 'fake';
  calls: { messages: ChatMessage[]; opts?: ChatOptions }[] = [];

  constructor(private readonly reply: string | (() => string)) {}

  async chat(messages: ChatMessage[], opts?: ChatOptions): Promise<string> {
    this.calls.push({ messages, ...(opts ? { opts } : {}) });
    return typeof this.reply === 'function' ? this.reply() : this.reply;
  }

  async *streamChat(messages: ChatMessage[], opts?: ChatOptions): AsyncIterable<string> {
    yield await this.chat(messages, opts);
  }

  get lastSystemPrompt(): string {
    return this.calls.at(-1)?.messages[0]?.content ?? '';
  }
}

function useProvider(reply: string | (() => string)): FakeProvider {
  const provider = new FakeProvider(reply);
  setProvider(provider);
  return provider;
}

after(async () => {
  setProvider(undefined);
  if (created.length) {
    await query('delete from users where discord_user_id = any($1)', [created]);
  }
  await closePool();
});

describe('chat loop', () => {
  it('creates the user, character and conversation on first message', async () => {
    const provider = useProvider('*She looks up.* "You made it."');
    const userId = testUserId();

    const result = await respond(userId, 'hello?');

    // beats and dialogue get split onto their own lines before saving
    assert.equal(result.reply, '*She looks up.*\n\n"You made it."');
    assert.equal(result.character.name, DEFAULT_CHARACTER.name);
    assert.match(provider.lastSystemPrompt, new RegExp(DEFAULT_CHARACTER.name));
  });

  it('persists both sides of the exchange in order', async () => {
    useProvider('a reply');
    const userId = testUserId();

    const result = await respond(userId, 'first thing');
    const history = await recentMessages(result.conversationId, 10);

    assert.deepEqual(
      history.map((m) => [m.role, m.content]),
      [
        ['user', 'first thing'],
        ['assistant', 'a reply'],
      ],
    );
  });

  it('feeds prior turns back into the next prompt', async () => {
    const provider = useProvider('second reply');
    const userId = testUserId();

    await respond(userId, 'turn one');
    await respond(userId, 'turn two');

    const contents = provider.calls.at(-1)!.messages.map((m) => m.content);

    assert.ok(contents.includes('turn one'), 'earlier user turn should be in context');
    assert.ok(contents.includes('turn two'), 'current user turn should be in context');
  });

  it('continues without a user message', async () => {
    useProvider('the character keeps going');
    const userId = testUserId();

    await respond(userId, 'set the scene');
    const result = await respond(userId);
    const history = await recentMessages(result.conversationId, 10);

    assert.equal(history.filter((m) => m.role === 'user').length, 1);
    assert.equal(history.filter((m) => m.role === 'assistant').length, 2);
  });

  it('applies the user message-length preference to max tokens', async () => {
    const provider = useProvider('short');
    const userId = testUserId();

    await respond(userId, 'hi');
    await updateUser(userId, { messageLength: 'high' });
    await respond(userId, 'again');

    assert.equal(provider.calls[0]?.opts?.maxTokens, 350);
    assert.equal(provider.calls[1]?.opts?.maxTokens, 800);
  });

  it('rejects an empty model reply instead of storing it', async () => {
    useProvider('   ');
    const userId = testUserId();

    await assert.rejects(() => respond(userId, 'say nothing'), /empty reply/);
  });

  it('does not persist an assistant message when the model fails', async () => {
    const userId = testUserId();
    const first = await (async () => {
      useProvider('ok');
      return respond(userId, 'warm up');
    })();

    setProvider({
      model: 'broken',
      chat: () => Promise.reject(new Error('provider exploded')),
      streamChat: async function* () {},
    });

    await assert.rejects(() => respond(userId, 'this will fail'), /provider exploded/);

    const history = await recentMessages(first.conversationId, 10);
    assert.equal(history.filter((m) => m.role === 'assistant').length, 1);
    assert.equal(history.at(-1)?.content, 'this will fail', 'user turn is kept for a retry');
  });
});
