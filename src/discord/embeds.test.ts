import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Character } from '../services/characters.js';
import type { UserSettings } from '../services/users.js';
import { characterCard, code, failure, settingChanged, success, truncate } from './embeds.js';

const user: UserSettings = {
  discordUserId: 'u1',
  displayName: 'Nate',
  gender: 'male',
  messageLength: 'medium',
};

const character: Character = {
  id: 'c1',
  ownerUserId: 'u1',
  name: 'Kade',
  personality: 'Cynical mercenary.',
  instructions: 'Never reveal the client.',
  narrationStyle: 'italics',
  isPreset: false,
};

// discord rejects the whole message if any of these are blown
function assertWithinDiscordLimits(embed: { data: Record<string, unknown> }): void {
  const data = embed.data as {
    title?: string;
    description?: string;
    fields?: { name: string; value: string }[];
    footer?: { text: string };
  };

  if (data.title) assert.ok(data.title.length <= 256, 'title over 256 chars');
  if (data.description) assert.ok(data.description.length <= 4096, 'description over 4096 chars');
  if (data.footer) assert.ok(data.footer.text.length <= 2048, 'footer over 2048 chars');

  const fields = data.fields ?? [];
  assert.ok(fields.length <= 25, 'more than 25 fields');

  for (const field of fields) {
    assert.ok(field.name.length <= 256, `field name over 256: ${field.name}`);
    assert.ok(field.value.length <= 1024, `field value over 1024: ${field.name}`);
    assert.ok(field.value.length > 0, `field value empty: ${field.name}`);
  }

  const total =
    (data.title?.length ?? 0) +
    (data.description?.length ?? 0) +
    (data.footer?.text.length ?? 0) +
    fields.reduce((sum, f) => sum + f.name.length + f.value.length, 0);

  assert.ok(total <= 6000, `embed total ${total} over 6000 chars`);
}

describe('embeds', () => {
  it('builds a character card within limits', () => {
    assertWithinDiscordLimits(characterCard(character, user));
  });

  it('survives a personality longer than a field allows', () => {
    const wordy = { ...character, personality: 'x'.repeat(5000), instructions: 'y'.repeat(5000) };
    const embed = characterCard(wordy, user);

    assertWithinDiscordLimits(embed);
    const fields = (embed.data as { fields: { name: string; value: string }[] }).fields;
    assert.ok(fields[0]?.value.endsWith('…'), 'long personality should be truncated with an ellipsis');
  });

  it('never emits an empty field value', () => {
    const bare = { ...character, personality: null, instructions: null };
    assertWithinDiscordLimits(characterCard(bare, user));
  });

  it('shows before and after on a setting change', () => {
    const embed = settingChanged('Your name', 'Old', 'New');
    const fields = (embed.data as { fields: { name: string; value: string }[] }).fields;

    assert.equal(fields[0]?.value, '`Old`');
    assert.equal(fields[1]?.value, '`New`');
    assertWithinDiscordLimits(embed);
  });

  it('renders an unset previous value rather than blank', () => {
    const embed = settingChanged('Your name', null, 'New');
    const fields = (embed.data as { fields: { name: string; value: string }[] }).fields;

    assert.equal(fields[0]?.value, '_not set_');
    assertWithinDiscordLimits(embed);
  });

  it('truncates a very long setting value', () => {
    assertWithinDiscordLimits(settingChanged('Personality', 'a'.repeat(3000), 'b'.repeat(3000)));
  });

  it('keeps failure and success embeds within limits', () => {
    assertWithinDiscordLimits(failure('x'.repeat(5000)));
    assertWithinDiscordLimits(success({ title: 'Done', description: 'y'.repeat(5000) }));
  });

  it('truncate leaves short text alone', () => {
    assert.equal(truncate('short', 100), 'short');
    assert.equal(truncate('x'.repeat(50), 10).length, 10);
  });

  it('uses inline code for one line and a fenced block for many', () => {
    assert.equal(code('one line'), '`one line`');
    assert.equal(code('first\nsecond'), '```\nfirst\nsecond\n```');
  });

  it('neutralises backticks so a code span cannot be broken out of', () => {
    assert.ok(!code('evil ` backtick').includes('` backtick'));
    assert.ok(!code('```js\nalert(1)').includes('```js'));
  });

  it('keeps multi-line setting values readable instead of collapsed', () => {
    const embed = settingChanged('Personality', 'old', 'line one\nline two');
    const fields = (embed.data as { fields: { name: string; value: string; inline?: boolean }[] }).fields;

    assert.match(fields[1]?.value ?? '', /^```\n/, 'multi-line value should be a fenced block');
    assert.notEqual(fields[0]?.inline, true, 'block values should not sit in inline columns');
    assertWithinDiscordLimits(embed);
  });
});
