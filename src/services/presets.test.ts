import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closePool, query } from '../db/pool.js';
import { cloneFromPreset, createCharacter, getCharacter, listPresets } from './characters.js';
import {
  createConversation,
  deleteConversation,
  getActive,
  listConversations,
  setActive,
} from './conversations.js';
import { appendMessage, countMessages } from './messages.js';
import { ensureUser } from './users.js';

const created: string[] = [];

async function testUser(): Promise<string> {
  const id = `test-${process.hrtime.bigint()}`;
  created.push(id);
  await ensureUser(id);
  return id;
}

after(async () => {
  if (created.length) {
    await query('delete from users where discord_user_id = any($1)', [created]);
  }
  await closePool();
});

describe('presets and multiple conversations', () => {
  it('keeps separate history per conversation', async () => {
    const userId = await testUser();
    const a = await createCharacter({ ownerUserId: userId, name: 'Kade' });
    const b = await createCharacter({ ownerUserId: userId, name: 'Mira' });

    const first = await createConversation({ userId, characterId: a.id });
    await appendMessage({ conversationId: first.id, role: 'user', content: 'to kade' });

    const second = await createConversation({ userId, characterId: b.id });
    await appendMessage({ conversationId: second.id, role: 'user', content: 'to mira' });

    assert.equal(await countMessages(first.id), 1);
    assert.equal(await countMessages(second.id), 1);
  });

  it('preserves history when switching away and back', async () => {
    const userId = await testUser();
    const character = await createCharacter({ ownerUserId: userId, name: 'Kade' });

    const first = await createConversation({ userId, characterId: character.id });
    await appendMessage({ conversationId: first.id, role: 'user', content: 'remember this' });

    await createConversation({ userId, characterId: character.id });
    await setActive(userId, first.id);

    const active = await getActive(userId);
    assert.equal(active?.id, first.id);
    assert.equal(await countMessages(first.id), 1);
  });

  it('starting from a preset does not disturb the preset', async () => {
    const userId = await testUser();
    const preset = await createCharacter({
      ownerUserId: userId,
      name: 'Detective',
      personality: 'observant',
      narrationStyle: 'plain',
      isPreset: true,
    });

    const spawned = await cloneFromPreset(preset.id, userId);
    await createConversation({ userId, characterId: spawned.id });
    await appendMessage({ conversationId: (await getActive(userId))!.id, role: 'user', content: 'hi' });

    const stillThere = await getCharacter(preset.id);
    assert.equal(stillThere?.isPreset, true);
    assert.equal(stillThere?.name, 'Detective');
    assert.equal((await listPresets(userId)).length, 1, 'the clone must not appear as a preset');
  });

  it('deleting a conversation takes its messages with it', async () => {
    const userId = await testUser();
    const character = await createCharacter({ ownerUserId: userId, name: 'Kade' });
    const conversation = await createConversation({ userId, characterId: character.id });

    await appendMessage({ conversationId: conversation.id, role: 'user', content: 'gone soon' });
    await deleteConversation(conversation.id);

    assert.equal(await countMessages(conversation.id), 0);
    assert.equal(await getActive(userId), null);
  });

  it('leaves another conversation active after deleting the current one', async () => {
    const userId = await testUser();
    const character = await createCharacter({ ownerUserId: userId, name: 'Kade' });

    const keep = await createConversation({ userId, characterId: character.id });
    const drop = await createConversation({ userId, characterId: character.id });

    await deleteConversation(drop.id);

    const remaining = await listConversations(userId);
    assert.equal(remaining.length, 1);

    await setActive(userId, remaining[0]!.id);
    assert.equal((await getActive(userId))?.id, keep.id);
  });
});
