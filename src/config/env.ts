import 'dotenv/config';

// grouped and read lazily so migrate doesn't need a discord token and register
// doesn't need a database

function required<K extends string>(names: readonly K[]): Record<K, string> {
  const out = {} as Record<K, string>;
  const missing: string[] = [];

  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) out[name] = value;
    else missing.push(name);
  }

  if (missing.length) {
    throw new Error(`Missing env: ${missing.join(', ')}. Copy .env.example to .env and fill it in.`);
  }
  return out;
}

function optional(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

function int(name: string, fallback: number): number {
  const raw = optional(name);
  if (!raw) return fallback;

  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) throw new Error(`${name} must be an integer, got "${raw}".`);
  return parsed;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = optional(name)?.toLowerCase();
  if (!raw) return fallback;
  if (['true', '1', 'yes', 'on'].includes(raw)) return true;
  if (['false', '0', 'no', 'off'].includes(raw)) return false;
  throw new Error(`${name} must be true or false, got "${raw}".`);
}

function memoize<T>(load: () => T): () => T {
  let cached: T | undefined;
  return () => (cached ??= load());
}

export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const discordEnv = memoize(() => {
  const env = required(['DISCORD_TOKEN', 'DISCORD_CLIENT_ID']);
  return {
    token: env.DISCORD_TOKEN,
    clientId: env.DISCORD_CLIENT_ID,
    guildId: optional('DISCORD_GUILD_ID'),
  };
});

export const databaseEnv = memoize(() => ({
  url: required(['DATABASE_URL']).DATABASE_URL,
  ssl: bool('DATABASE_SSL', true),
}));

export const llmEnv = memoize(() => {
  const env = required(['TOGETHER_API_KEY', 'LLM_MODEL']);
  return {
    apiKey: env.TOGETHER_API_KEY,
    baseUrl: optional('LLM_BASE_URL') ?? 'https://api.together.xyz/v1',
    model: env.LLM_MODEL,
  };
});

export const runtimeEnv = memoize(() => {
  const nodeEnv = optional('NODE_ENV') ?? 'development';
  const logLevel = (optional('LOG_LEVEL') ?? 'info') as LogLevel;

  if (!LOG_LEVELS.includes(logLevel)) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join('|')}, got "${logLevel}".`);
  }

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    logLevel,
    // off by default. discord can't really stream, only edit messages, and the
    // flicker plus the "(edited)" tag looks worse than one clean reply.
    streamResponses: bool('STREAM_RESPONSES', false),
    streamEditIntervalMs: int('STREAM_EDIT_INTERVAL_MS', 1000),
    contextTokenBudget: int('CONTEXT_TOKEN_BUDGET', 6000),
  };
});
