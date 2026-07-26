import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { DEFAULT_CHARACTER } from '../config/defaults.js';
import { closePool, query } from '../db/pool.js';
import { createCharacter, getCharacter } from './characters.js';
import {
  createConversation,
  deleteConversation,
  ensureActive,
  getActive,
  listConversations,
  renameConversation,
  setActive,
} from './conversations.js';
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

describe('conversations', () => {
  it('creates a default character and conversation on first contact', async () => {
    const userId = `test-${process.hrtime.bigint()}`;
    created.push(userId);

    const conversation = await ensureActive(userId);
    const character = await getCharacter(conversation.characterId);

    assert.equal(conversation.isActive, true);
    assert.equal(character?.name, DEFAULT_CHARACTER.name);
    assert.equal(character?.ownerUserId, userId);
  });

  it('reuses the existing active conversation instead of making another', async () => {
    const userId = await testUser();

    const first = await ensureActive(userId);
    const second = await ensureActive(userId);

    assert.equal(second.id, first.id);
    assert.equal((await listConversations(userId)).length, 1);
  });

  it('keeps exactly one conversation active as new ones are created', async () => {
    const userId = await testUser();
    const character = await createCharacter({ ownerUserId: userId, name: 'Nia' });

    const first = await createConversation({ userId, characterId: character.id, title: 'One' });
    const second = await createConversation({ userId, characterId: character.id, title: 'Two' });

    const active = await getActive(userId);
    const all = await listConversations(userId);

    assert.equal(active?.id, second.id);
    assert.equal(all.filter((c) => c.isActive).length, 1);
    assert.notEqual(first.id, second.id);
  });

  it('switches the active conversation', async () => {
    const userId = await testUser();
    const character = await createCharacter({ ownerUserId: userId, name: 'Nia' });

    const first = await createConversation({ userId, characterId: character.id });
    await createConversation({ userId, characterId: character.id });

    const switched = await setActive(userId, first.id);
    const active = await getActive(userId);

    assert.equal(switched.isActive, true);
    assert.equal(active?.id, first.id);
    assert.equal((await listConversations(userId)).filter((c) => c.isActive).length, 1);
  });

  it('refuses to activate someone else conversation', async () => {
    const owner = await testUser();
    const intruder = await testUser();
    const character = await createCharacter({ ownerUserId: owner, name: 'Nia' });
    const conversation = await createConversation({ userId: owner, characterId: character.id });

    await assert.rejects(() => setActive(intruder, conversation.id), /does not belong/);
  });

  it('renames and deletes', async () => {
    const userId = await testUser();
    const character = await createCharacter({ ownerUserId: userId, name: 'Nia' });
    const conversation = await createConversation({ userId, characterId: character.id });

    const renamed = await renameConversation(conversation.id, 'The tavern job');
    assert.equal(renamed.title, 'The tavern job');

    await deleteConversation(conversation.id);
    assert.equal(await getActive(userId), null);
  });
});
