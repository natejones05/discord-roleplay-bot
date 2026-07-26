import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closePool, query } from '../db/pool.js';
import { getLogChannel, setLogChannel } from './guilds.js';

const created: string[] = [];

function testGuild(): string {
  const id = `test-guild-${process.hrtime.bigint()}`;
  created.push(id);
  return id;
}

after(async () => {
  if (created.length) {
    await query('delete from guild_settings where guild_id = any($1)', [created]);
  }
  await closePool();
});

describe('guild settings', () => {
  it('has no log channel until one is set', async () => {
    assert.equal(await getLogChannel(testGuild()), null);
  });

  it('stores and reads back a log channel', async () => {
    const guild = testGuild();
    await setLogChannel(guild, '12345');

    assert.equal(await getLogChannel(guild), '12345');
  });

  it('overwrites rather than erroring on a second set', async () => {
    const guild = testGuild();
    await setLogChannel(guild, '111');
    await setLogChannel(guild, '222');

    assert.equal(await getLogChannel(guild), '222');
  });

  it('clears the channel when set to null', async () => {
    const guild = testGuild();
    await setLogChannel(guild, '333');
    await setLogChannel(guild, null);

    assert.equal(await getLogChannel(guild), null);
  });

  it('keeps guilds independent', async () => {
    const a = testGuild();
    const b = testGuild();

    await setLogChannel(a, 'channel-a');
    await setLogChannel(b, 'channel-b');

    assert.equal(await getLogChannel(a), 'channel-a');
    assert.equal(await getLogChannel(b), 'channel-b');
  });
});
