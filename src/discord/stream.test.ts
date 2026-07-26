import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { splitForDiscord } from './reply.js';
import { streamToDiscord, type StreamTarget } from './stream.js';

class FakeTarget implements StreamTarget {
  messages: string[] = [];
  editLog: string[] = [];

  async send(content: string): Promise<string> {
    this.messages.push(content);
    return String(this.messages.length - 1);
  }

  async edit(id: string, content: string): Promise<void> {
    this.messages[Number(id)] = content;
    this.editLog.push(content);
  }
}

async function* emit(parts: string[], delayMs = 0): AsyncIterable<string> {
  for (const part of parts) {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    yield part;
  }
}

describe('streaming renderer', () => {
  it('posts a placeholder before any tokens arrive', async () => {
    const target = new FakeTarget();
    await streamToDiscord(emit(['hi']), target, { intervalMs: 10_000, placeholder: 'thinking…' });

    assert.equal(target.editLog[0], 'hi');
    assert.equal(target.messages[0], 'hi', 'placeholder should be replaced by the final text');
  });

  it('ends with the complete text even when the throttle skips every interim edit', async () => {
    const target = new FakeTarget();
    const result = await streamToDiscord(emit(['one ', 'two ', 'three']), target, {
      intervalMs: 60_000,
    });

    assert.equal(result.text, 'one two three');
    assert.equal(target.messages[0], 'one two three');
  });

  it('throttles: many chunks produce far fewer edits', async () => {
    const target = new FakeTarget();
    const chunks = Array.from({ length: 200 }, (_, i) => `${i} `);

    const result = await streamToDiscord(emit(chunks), target, { intervalMs: 50 });

    assert.ok(result.edits < 20, `expected throttling, got ${result.edits} edits`);
    assert.equal(target.messages[0], chunks.join(''));
  });

  it('does edit periodically when chunks are slow', async () => {
    const target = new FakeTarget();
    const result = await streamToDiscord(emit(['a', 'b', 'c', 'd'], 12), target, { intervalMs: 10 });

    assert.ok(result.edits >= 2, 'expected interim edits across the stream');
    assert.equal(result.text, 'abcd');
  });

  it('spills past 2000 characters into extra messages', async () => {
    const target = new FakeTarget();
    const long = 'x'.repeat(2500);

    const result = await streamToDiscord(emit([long]), target, { intervalMs: 0 });

    assert.equal(result.messageIds.length, 2);
    assert.equal(target.messages.join('').length, 2500);
    assert.ok(target.messages.every((m) => m.length <= 2000));
  });

  it('keeps the full text intact across the split', async () => {
    const target = new FakeTarget();
    const paragraphs = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} of the reply.`).join('\n\n');

    const result = await streamToDiscord(emit([paragraphs]), target, { intervalMs: 0 });

    assert.equal(result.text, paragraphs);
    assert.deepEqual(target.messages, splitForDiscord(paragraphs));
  });

  it('handles an empty stream without crashing', async () => {
    const target = new FakeTarget();
    const result = await streamToDiscord(emit([]), target, { intervalMs: 10 });

    assert.equal(result.text, '');
    assert.equal(target.messages.length, 1);
  });
});
