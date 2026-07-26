import { query } from '../db/pool.js';

export const MESSAGE_LENGTHS = ['low', 'medium', 'high'] as const;
export type MessageLength = (typeof MESSAGE_LENGTHS)[number];

export interface UserSettings {
  discordUserId: string;
  displayName: string | null;
  gender: string | null;
  messageLength: MessageLength;
}

interface UserRow {
  discord_user_id: string;
  display_name: string | null;
  gender: string | null;
  message_length: MessageLength;
}

function toUser(row: UserRow): UserSettings {
  return {
    discordUserId: row.discord_user_id,
    displayName: row.display_name,
    gender: row.gender,
    messageLength: row.message_length,
  };
}

export function isMessageLength(value: string): value is MessageLength {
  return (MESSAGE_LENGTHS as readonly string[]).includes(value);
}

// everything starts here. a user row gets made the first time they interact.
export async function ensureUser(discordUserId: string): Promise<UserSettings> {
  const { rows } = await query<UserRow>(
    `insert into users (discord_user_id) values ($1)
     on conflict (discord_user_id) do nothing
     returning discord_user_id, display_name, gender, message_length`,
    [discordUserId],
  );

  if (rows[0]) return toUser(rows[0]);

  const existing = await query<UserRow>(
    `select discord_user_id, display_name, gender, message_length
     from users where discord_user_id = $1`,
    [discordUserId],
  );

  const row = existing.rows[0];
  if (!row) throw new Error(`user ${discordUserId} vanished between insert and select`);
  return toUser(row);
}

export async function getUser(discordUserId: string): Promise<UserSettings | null> {
  const { rows } = await query<UserRow>(
    `select discord_user_id, display_name, gender, message_length
     from users where discord_user_id = $1`,
    [discordUserId],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

const COLUMNS = {
  displayName: 'display_name',
  gender: 'gender',
  messageLength: 'message_length',
} as const;

export type UserPatch = Partial<Record<keyof typeof COLUMNS, string | null>>;

export async function updateUser(discordUserId: string, patch: UserPatch): Promise<UserSettings> {
  await ensureUser(discordUserId);

  const entries = Object.entries(patch).filter(([key]) => key in COLUMNS) as [
    keyof typeof COLUMNS,
    string | null,
  ][];

  if (!entries.length) {
    const user = await getUser(discordUserId);
    if (!user) throw new Error(`user ${discordUserId} not found`);
    return user;
  }

  const assignments = entries.map(([key], i) => `${COLUMNS[key]} = $${i + 2}`).join(', ');
  const values = entries.map(([, value]) => value);

  const { rows } = await query<UserRow>(
    `update users set ${assignments}
     where discord_user_id = $1
     returning discord_user_id, display_name, gender, message_length`,
    [discordUserId, ...values],
  );

  const row = rows[0];
  if (!row) throw new Error(`user ${discordUserId} not found`);
  return toUser(row);
}
