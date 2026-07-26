import { splitForDiscord } from './reply.js';

export interface StreamTarget {
  // posts a new message, returns its id
  send(content: string): Promise<string>;
  edit(id: string, content: string): Promise<void>;
}

export interface StreamOptions {
  intervalMs: number;
  // shown before the first token lands
  placeholder?: string;
}

export interface StreamResult {
  text: string;
  messageIds: string[];
  edits: number;
}

// discord can't stream so we post a placeholder and edit it as tokens come in.
// edits are throttled, one per token would hit the rate limit instantly.
// anything past 2000 chars spills into more messages, each edited as it fills.
export async function streamToDiscord(
  chunks: AsyncIterable<string>,
  target: StreamTarget,
  options: StreamOptions,
): Promise<StreamResult> {
  const messageIds: string[] = [];
  let text = '';
  let rendered = '';
  let edits = 0;
  let lastFlush = 0;

  const flush = async (): Promise<void> => {
    if (text === rendered) return;

    for (const [index, part] of splitForDiscord(text).entries()) {
      const existing = messageIds[index];

      if (existing === undefined) {
        messageIds.push(await target.send(part));
        edits++;
        continue;
      }

      // only edit the message that actually changed
      if (splitForDiscord(rendered)[index] === part) continue;

      await target.edit(existing, part);
      edits++;
    }

    rendered = text;
    lastFlush = performance.now();
  };

  const placeholder = options.placeholder ?? '…';
  messageIds.push(await target.send(placeholder));
  rendered = placeholder;
  lastFlush = performance.now();

  for await (const chunk of chunks) {
    text += chunk;
    if (performance.now() - lastFlush >= options.intervalMs) await flush();
  }

  // throttle can eat the last chunk so always finish with a real edit
  await flush();

  return { text, messageIds, edits };
}
