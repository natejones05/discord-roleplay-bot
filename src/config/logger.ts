import { LOG_LEVELS, runtimeEnv, type LogLevel } from './env.js';

type Fields = Record<string, unknown>;

function stringify(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value.includes(' ') ? JSON.stringify(value) : value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function emit(level: LogLevel, message: string, fields?: Fields): void {
  if (LOG_LEVELS.indexOf(level) > LOG_LEVELS.indexOf(runtimeEnv().logLevel)) return;

  const extra = fields
    ? Object.entries(fields)
        .map(([k, v]) => ` ${k}=${stringify(v)}`)
        .join('')
    : '';
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${message}${extra}`;

  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = {
  error: (message: string, fields?: Fields) => emit('error', message, fields),
  warn: (message: string, fields?: Fields) => emit('warn', message, fields),
  info: (message: string, fields?: Fields) => emit('info', message, fields),
  debug: (message: string, fields?: Fields) => emit('debug', message, fields),
};
