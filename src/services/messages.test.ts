import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closePool, query } from '../db/pool.js';
import { createCharacter } from './characters.js';
import { createConversation } from './conversations.js';
import { clearMemory, getMemory, saveSummary } from './memory.js';
import {
  appendMessage,
  clearHistory,
  countMessages,
  deleteRecentAssistantTurns,
  lastMessage,
  messagesSince,
  recentMessages,
  updateContent,
} from './messages.js';
import { ensureUser } from './users.js';

const created: string[] = [];

async function testConversation(): Promise<string> {
  const userId = `test-${process.hrtime.bigint()}`;
  created.push(userId);

  await ensureUser(userId);
  const character = await createCharacter({ ownerUserId: userId, name: 'Nia' });
  const conversation = await createConversation({ userId, characterId: character.id });
  return conversation.id;
}

// builds alternating user/assistant turns, returns the convo id
async function withHistory(turns: number): Promise<string> {
  const conversationId = await testConversation();

  for (let i = 1; i <= turns; i++) {
    await appendMessage({ conversationId, role: 'user', content: `user ${i}` });
    await appendMessage({ conversationId, role: 'assistant', content: `assistant ${i}` });
  }

  return conversationId;
}

after(async () => {
  if (created.length) {
    await query('delete from users where discord_user_id = any($1)', [created]);
  }
  await closePool();
});

describe('messages', () => {
  it('numbers messages from 1 and increments', async () => {
    const conversationId = await testConversation();

    const first = await appendMessage({ conversationId, role: 'user', content: 'hi' });
    const second = await appendMessage({ conversationId, role: 'assistant', content: 'hello' });

    assert.equal(first.seq, '1');
    assert.equal(second.seq, '2');
  });

  it('numbers each conversation independently', async () => {
    const a = await testConversation();
    const b = await testConversation();

    await appendMessage({ conversationId: a, role: 'user', content: 'one' });
    await appendMessage({ conversationId: a, role: 'user', content: 'two' });
    const other = await appendMessage({ conversationId: b, role: 'user', content: 'first here' });

    assert.equal(other.seq, '1');
  });

  it('assigns distinct seq values under concurrent appends', async () => {
    const conversationId = await testConversation();

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        appendMessage({ conversationId, role: 'user', content: `concurrent ${i}` }),
      ),
    );

    const seqs = results
      .filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof appendMessage>>> =>
        r.status === 'fulfilled',
      )
      .map((r) => r.value.seq);

    assert.equal(new Set(seqs).size, seqs.length, 'no two messages may share a seq');
  });

  it('returns recent messages oldest-first', async () => {
    const conversationId = await withHistory(5);
    const recent = await recentMessages(conversationId, 4);

    assert.deepEqual(
      recent.map((m) => m.content),
      ['user 4', 'assistant 4', 'user 5', 'assistant 5'],
    );
  });

  it('reads everything after a given seq', async () => {
    const conversationId = await withHistory(3);
    const rest = await messagesSince(conversationId, '4');

    assert.deepEqual(
      rest.map((m) => m.content),
      ['user 3', 'assistant 3'],
    );
  });

  it('finds the last message, optionally by role', async () => {
    const conversationId = await withHistory(2);
    await appendMessage({ conversationId, role: 'user', content: 'dangling' });

    assert.equal((await lastMessage(conversationId))?.content, 'dangling');
    assert.equal((await lastMessage(conversationId, 'assistant'))?.content, 'assistant 2');
  });

  it('edits content in place', async () => {
    const conversationId = await testConversation();
    const message = await appendMessage({ conversationId, role: 'assistant', content: 'draft' });

    const edited = await updateContent(message.id, 'final');

    assert.equal(edited.content, 'final');
    assert.equal(edited.seq, message.seq);
  });

  it('deletes the last N assistant turns and anything after them', async () => {
    const conversationId = await withHistory(4);

    const removed = await deleteRecentAssistantTurns(conversationId, 2);
    const left = await recentMessages(conversationId, 50);

    assert.deepEqual(
      removed.map((m) => m.content),
      ['user 3', 'assistant 3', 'user 4', 'assistant 4'],
    );
    assert.deepEqual(
      left.map((m) => m.content),
      ['user 1', 'assistant 1', 'user 2', 'assistant 2'],
    );
  });

  it('deletes what it can when asked for more turns than exist', async () => {
    const conversationId = await withHistory(2);

    const removed = await deleteRecentAssistantTurns(conversationId, 99);

    assert.equal(removed.length, 4);
    assert.equal(await countMessages(conversationId), 0);
  });

  it('does nothing on an empty conversation', async () => {
    const conversationId = await testConversation();

    assert.deepEqual(await deleteRecentAssistantTurns(conversationId, 3), []);
    assert.equal(await lastMessage(conversationId), null);
  });

  it('keeps numbering after a delete without colliding', async () => {
    const conversationId = await withHistory(3);
    await deleteRecentAssistantTurns(conversationId, 1);

    const next = await appendMessage({ conversationId, role: 'user', content: 'after delete' });

    assert.equal(next.seq, '5');
  });

  it('clears history', async () => {
    const conversationId = await withHistory(3);

    assert.equal(await clearHistory(conversationId), 6);
    assert.equal(await countMessages(conversationId), 0);
  });
});

describe('memory', () => {
  it('starts empty', async () => {
    assert.equal(await getMemory(await testConversation()), null);
  });

  it('upserts the summary and watermark', async () => {
    const conversationId = await testConversation();

    await saveSummary(conversationId, 'They met at the docks.', '10');
    const updated = await saveSummary(conversationId, 'They met at the docks, then argued.', '20');

    assert.equal(updated.summary, 'They met at the docks, then argued.');
    assert.equal(updated.summarizedThroughSeq, '20');
  });

  it('clears', async () => {
    const conversationId = await testConversation();
    await saveSummary(conversationId, 'something', '1');

    await clearMemory(conversationId);

    assert.equal(await getMemory(conversationId), null);
  });
});
