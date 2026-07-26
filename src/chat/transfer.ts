import type { Character } from '../services/characters.js';
import type { Message } from '../services/messages.js';

export const EXPORT_VERSION = 1;

export interface ExportedConversation {
  version: number;
  exportedAt: string;
  title: string | null;
  character: {
    name: string;
    personality: string | null;
    instructions: string | null;
    narrationStyle: string;
  };
  messages: { role: 'user' | 'assistant'; content: string }[];
}

export function serialize(
  character: Character,
  messages: Message[],
  title: string | null,
  exportedAt: string,
): ExportedConversation {
  return {
    version: EXPORT_VERSION,
    exportedAt,
    title,
    character: {
      name: character.name,
      personality: character.personality,
      instructions: character.instructions,
      narrationStyle: character.narrationStyle,
    },
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  };
}

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ImportError(`${field} must be a non-empty string`);
  }
  return value;
}

function asOptionalString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new ImportError(`${field} must be a string or null`);
  return value;
}

// files come from users so don't trust any of it
export function parseExport(raw: string): ExportedConversation {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ImportError('that file is not valid JSON');
  }

  if (typeof data !== 'object' || data === null) throw new ImportError('expected a JSON object');
  const record = data as Record<string, unknown>;

  if (record.version !== EXPORT_VERSION) {
    throw new ImportError(`unsupported export version ${String(record.version)}`);
  }

  const character = record.character;
  if (typeof character !== 'object' || character === null) {
    throw new ImportError('missing character');
  }
  const characterRecord = character as Record<string, unknown>;

  if (!Array.isArray(record.messages)) throw new ImportError('missing messages');

  const messages: ExportedConversation['messages'] = record.messages.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new ImportError(`message ${i + 1} is not an object`);
    }
    const message = entry as Record<string, unknown>;
    const role = message.role;

    if (typeof role !== 'string' || (role !== 'user' && role !== 'assistant')) {
      throw new ImportError(`message ${i + 1} has an unknown role`);
    }

    return { role, content: asString(message.content, `message ${i + 1} content`) };
  });

  const narrationStyle = asOptionalString(characterRecord.narrationStyle, 'narrationStyle');

  return {
    version: EXPORT_VERSION,
    exportedAt: asOptionalString(record.exportedAt, 'exportedAt') ?? '',
    title: asOptionalString(record.title, 'title'),
    character: {
      name: asString(characterRecord.name, 'character name'),
      personality: asOptionalString(characterRecord.personality, 'personality'),
      instructions: asOptionalString(characterRecord.instructions, 'instructions'),
      narrationStyle: narrationStyle === 'plain' ? 'plain' : 'italics',
    },
    messages,
  };
}
