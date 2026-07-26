import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closePool, query } from '../db/pool.js';
import { ensureUser, getUser, updateUser } from './users.js';

// runs against the local postgres from npm run db:up

const created: string[] = [];

function testUserId(): string {
  const id = `test-${process.hrtime.bigint()}`;
  created.push(id);
  return id;
}

after(async () => {
  if (created.length) {
    await query('delete from users where discord_user_id = any($1)', [created]);
  }
  await closePool();
});

describe('users', () => {
  it('creates a user with defaults on first contact', async () => {
    const user = await ensureUser(testUserId());

    assert.equal(user.displayName, null);
    assert.equal(user.gender, null);
    assert.equal(user.messageLength, 'medium');
  });

  it('is idempotent', async () => {
    const id = testUserId();
    const first = await ensureUser(id);
    await updateUser(id, { displayName: 'Alex' });
    const second = await ensureUser(id);

    assert.equal(second.discordUserId, first.discordUserId);
    assert.equal(second.displayName, 'Alex', 'ensureUser must not reset existing settings');
  });

  it('updates only the fields it is given', async () => {
    const id = testUserId();
    await updateUser(id, { displayName: 'Sam', gender: 'nonbinary' });
    const updated = await updateUser(id, { messageLength: 'high' });

    assert.equal(updated.displayName, 'Sam');
    assert.equal(updated.gender, 'nonbinary');
    assert.equal(updated.messageLength, 'high');
  });

  it('creates the user if updating one that does not exist yet', async () => {
    const id = testUserId();
    const user = await updateUser(id, { displayName: 'Jordan' });

    assert.equal(user.displayName, 'Jordan');
  });

  it('clears a field when set to null', async () => {
    const id = testUserId();
    await updateUser(id, { gender: 'female' });
    const cleared = await updateUser(id, { gender: null });

    assert.equal(cleared.gender, null);
  });

  it('rejects a message length outside the allowed set', async () => {
    const id = testUserId();
    await assert.rejects(
      () => updateUser(id, { messageLength: 'enormous' as never }),
      /message_length/,
    );
  });

  it('returns null for an unknown user', async () => {
    assert.equal(await getUser('nobody-here'), null);
  });
});
