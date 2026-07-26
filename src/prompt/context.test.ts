import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Character } from '../services/characters.js';
import type { Message } from '../services/messages.js';
import type { UserSettings } from '../services/users.js';
import { buildContext, estimateTokens } from './context.js';
import { buildSystemPrompt } from './system.js';

const character: Character = {
  id: 'c1',
  ownerUserId: 'u1',
  name: 'Kade',
  personality: 'Cynical mercenary.',
  instructions: 'Never reveal the client.',
  narrationStyle: 'italics',
  isPreset: false,
};

const user: UserSettings = {
  discordUserId: 'u1',
  displayName: 'Nate',
  gender: 'male',
  messageLength: 'medium',
};

function history(count: number, size = 100): Message[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    conversationId: 'conv',
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `${i}`.padEnd(size, 'x'),
    seq: String(i + 1),
    discordMessageId: null,
  }));
}

describe('system prompt', () => {
  it('includes character, user and style directives', () => {
    const prompt = buildSystemPrompt(character, user);

    assert.match(prompt, /You are Kade\./);
    assert.match(prompt, /Cynical mercenary\./);
    assert.match(prompt, /Never reveal the client\./);
    assert.match(prompt, /Nate/);
    assert.match(prompt, /male/);
    assert.match(prompt, /asterisks/);
  });

  it('carries the contractual limit', () => {
    assert.match(buildSystemPrompt(character, user), /adult/i);
  });

  it('does not tell the character to refuse or hedge', () => {
    const prompt = buildSystemPrompt(character, user).toLowerCase();

    for (const phrase of ['decline', 'refuse', 'you must not', 'content policy', 'apologize']) {
      assert.ok(!prompt.includes(phrase), `system prompt should not contain "${phrase}"`);
    }
  });

  it('omits the user line when nothing is set', () => {
    const anon = { ...user, displayName: null, gender: null };
    assert.doesNotMatch(buildSystemPrompt(character, anon), /You are talking to/);
  });

  it('switches narration directive with the character setting', () => {
    const italics = buildSystemPrompt(character, user);
    const plain = buildSystemPrompt({ ...character, narrationStyle: 'plain' }, user);

    assert.match(italics, /render in italics/);
    assert.match(plain, /Do not use asterisks/);
    assert.doesNotMatch(plain, /render in italics/);
  });
});

describe('context builder', () => {
  it('puts the system prompt first and history in order', () => {
    const built = buildContext({
      character,
      user,
      history: history(4),
      budget: 6000,
      reserveForReply: 350,
    });

    assert.equal(built.messages[0]?.role, 'system');
    assert.equal(built.messages.at(-1)?.content.startsWith('3'), true);
    assert.equal(built.dropped.length, 0);
  });

  it('includes the memory summary when present', () => {
    const built = buildContext({
      character,
      user,
      summary: 'They robbed the caravan.',
      history: history(2),
      budget: 6000,
      reserveForReply: 350,
    });

    assert.match(built.messages[1]?.content ?? '', /robbed the caravan/);
    assert.equal(built.messages[1]?.role, 'system');
  });

  it('drops the oldest messages when over budget, keeping the newest', () => {
    const built = buildContext({
      character,
      user,
      history: history(40, 400),
      budget: 1500,
      reserveForReply: 350,
    });

    assert.ok(built.dropped.length > 0, 'expected trimming');
    assert.equal(built.messages.at(-1)?.content.startsWith('39'), true);
    assert.ok(built.estimatedTokens <= 1500 - 350);
  });

  it('never drops the system prompt even with a tiny budget', () => {
    const built = buildContext({
      character,
      user,
      history: history(20, 400),
      budget: 200,
      reserveForReply: 150,
    });

    assert.equal(built.messages.length, 1);
    assert.equal(built.messages[0]?.role, 'system');
    assert.equal(built.dropped.length, 20);
  });

  it('estimates tokens from length', () => {
    assert.equal(estimateTokens('a'.repeat(400)), 100);
  });
});
