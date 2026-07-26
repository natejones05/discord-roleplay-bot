const DISCORD_LIMIT = 2000;

// discord rejects anything over 2000 chars. break on paragraphs first, then sentences,
// then mid-word if we have to.
export function splitForDiscord(text: string, limit = DISCORD_LIMIT): string[] {
  if (text.length <= limit) return [text];

  const chunks: string[] = [];
  let rest = text;

  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const breakAt = lastBreak(window);

    chunks.push(rest.slice(0, breakAt).trimEnd());
    rest = rest.slice(breakAt).trimStart();
  }

  if (rest) chunks.push(rest);
  return chunks;
}

function lastBreak(window: string): number {
  for (const pattern of ['\n\n', '\n', '. ', ' ']) {
    const at = window.lastIndexOf(pattern);
    if (at > window.length * 0.5) return at + pattern.length;
  }
  return window.length;
}
