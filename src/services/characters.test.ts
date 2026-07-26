import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closePool, query } from '../db/pool.js';
import {
  cloneFromPreset,
  createCharacter,
  getCharacter,
  listCharacters,
  listPresets,
  updateCharacter,
} from './characters.js';
import { ensureUser } from './users.js';

const created: string[] = [];

async function testOwner(): Promise<string> {
  const id = `test-${process.hrtime.bigint()}`;
  created.push(id);
  await ensureUser(id);
  return id;
}

after(async () => {
  // characters cascade from users
  if (created.length) {
    await query('delete from users where discord_user_id = any($1)', [created]);
  }
  await closePool();
});

describe('characters', () => {
  it('defaults narration style to italics', async () => {
    const character = await createCharacter({ ownerUserId: await testOwner(), name: 'Mira' });

    assert.equal(character.narrationStyle, 'italics');
    assert.equal(character.isPreset, false);
  });

  it('round-trips through the database', async () => {
    const character = await createCharacter({
      ownerUserId: await testOwner(),
      name: 'Kell',
      personality: 'blunt, dry humour',
      instructions: 'never break character',
      narrationStyle: 'plain',
    });

    const loaded = await getCharacter(character.id);
    assert.deepEqual(loaded, character);
  });

  it('updates fields independently', async () => {
    const character = await createCharacter({ ownerUserId: await testOwner(), name: 'Rae' });
    const renamed = await updateCharacter(character.id, { name: 'Raelyn' });
    const restyled = await updateCharacter(character.id, { narrationStyle: 'plain' });

    assert.equal(renamed.name, 'Raelyn');
    assert.equal(restyled.name, 'Raelyn');
    assert.equal(restyled.narrationStyle, 'plain');
  });

  it('rejects an unknown narration style', async () => {
    const character = await createCharacter({ ownerUserId: await testOwner(), name: 'Vex' });

    await assert.rejects(
      () => updateCharacter(character.id, { narrationStyle: 'interpretive dance' as never }),
      /narration_style/,
    );
  });

  it('lists only the owner characters, presets separately', async () => {
    const owner = await testOwner();
    const other = await testOwner();

    await createCharacter({ ownerUserId: owner, name: 'Owned' });
    await createCharacter({ ownerUserId: owner, name: 'Template', isPreset: true });
    await createCharacter({ ownerUserId: other, name: 'Someone else' });

    const mine = await listCharacters(owner);
    const presets = await listPresets(owner);

    assert.deepEqual(
      mine.map((c) => c.name),
      ['Owned', 'Template'],
    );
    assert.deepEqual(
      presets.map((c) => c.name),
      ['Template'],
    );
  });

  it('clones a preset into an independent character', async () => {
    const owner = await testOwner();
    const preset = await createCharacter({
      ownerUserId: owner,
      name: 'Detective',
      personality: 'observant',
      narrationStyle: 'plain',
      isPreset: true,
    });

    const clone = await cloneFromPreset(preset.id, owner);
    await updateCharacter(clone.id, { name: 'Detective Ross' });

    const untouched = await getCharacter(preset.id);
    assert.notEqual(clone.id, preset.id);
    assert.equal(clone.isPreset, false);
    assert.equal(clone.personality, 'observant');
    assert.equal(clone.narrationStyle, 'plain');
    assert.equal(untouched?.name, 'Detective', 'editing a clone must not touch the preset');
  });

  it('throws when cloning a preset that does not exist', async () => {
    const owner = await testOwner();

    await assert.rejects(
      () => cloneFromPreset('00000000-0000-0000-0000-000000000000', owner),
      /not found/,
    );
  });
});
