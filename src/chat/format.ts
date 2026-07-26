import type { NarrationStyle } from '../prompt/narration.js';

// one *beat*. no newlines inside or a stray asterisk eats the rest of the reply
const BEAT = /\*[^*\n]+\*/g;

// puts each beat and each bit of dialogue on its own line.
// the model keeps writing run-on paragraphs however you word the prompt, and it gets
// worse once history has examples of it, so just fix the layout here.
export function enforceNarrationLayout(text: string): string {
  const parts: string[] = [];
  let cursor = 0;

  for (const match of text.matchAll(BEAT)) {
    const index = match.index ?? 0;

    const between = text.slice(cursor, index).trim();
    if (between) parts.push(between);

    parts.push(match[0].trim());
    cursor = index + match[0].length;
  }

  const tail = text.slice(cursor).trim();
  if (tail) parts.push(tail);

  // no beats, leave it alone
  if (parts.length <= 1) return text.trim();

  return parts.join('\n\n');
}

export function formatReply(text: string, style: NarrationStyle): string {
  return style === 'italics' ? enforceNarrationLayout(text) : text.trim();
}
