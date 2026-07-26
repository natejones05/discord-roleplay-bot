import { query } from '../db/pool.js';

export type Role = 'user' | 'assistant';

export interface Message {
  id: string;
  conversationId: string;
  role: Role;
  content: string;
  seq: string;
  discordMessageId: string | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: Role;
  content: string;
  // pg returns bigint as a string. leave it that way, avoids precision issues.
  seq: string;
  discord_message_id: string | null;
}

const SELECT = 'id, conversation_id, role, content, seq, discord_message_id';

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    seq: row.seq,
    discordMessageId: row.discord_message_id,
  };
}

export interface NewMessage {
  conversationId: string;
  role: Role;
  content: string;
  discordMessageId?: string | null;
}

// seq is worked out inside the insert so two appends at once can't read the same max.
// the unique (conversation_id, seq) constraint turns a real race into an error
// instead of two messages claiming the same spot.
export async function appendMessage(input: NewMessage): Promise<Message> {
  const { rows } = await query<MessageRow>(
    `insert into messages (conversation_id, role, content, discord_message_id, seq)
     select $1, $2, $3, $4, coalesce(max(seq), 0) + 1
       from messages where conversation_id = $1
     returning ${SELECT}`,
    [input.conversationId, input.role, input.content, input.discordMessageId ?? null],
  );

  const row = rows[0];
  if (!row) throw new Error('message insert returned nothing');
  return toMessage(row);
}

// oldest first, which is the order the model wants
export async function recentMessages(conversationId: string, limit: number): Promise<Message[]> {
  const { rows } = await query<MessageRow>(
    `select * from (
       select ${SELECT} from messages
       where conversation_id = $1
       order by seq desc
       limit $2
     ) recent order by seq`,
    [conversationId, limit],
  );
  return rows.map(toMessage);
}

export async function messagesSince(conversationId: string, afterSeq: string): Promise<Message[]> {
  const { rows } = await query<MessageRow>(
    `select ${SELECT} from messages
     where conversation_id = $1 and seq > $2
     order by seq`,
    [conversationId, afterSeq],
  );
  return rows.map(toMessage);
}

export async function countMessages(conversationId: string): Promise<number> {
  const { rows } = await query<{ count: string }>(
    'select count(*)::text as count from messages where conversation_id = $1',
    [conversationId],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function lastMessage(conversationId: string, role?: Role): Promise<Message | null> {
  const { rows } = await query<MessageRow>(
    `select ${SELECT} from messages
     where conversation_id = $1 and ($2::text is null or role = $2)
     order by seq desc
     limit 1`,
    [conversationId, role ?? null],
  );
  return rows[0] ? toMessage(rows[0]) : null;
}

export async function updateContent(messageId: string, content: string): Promise<Message> {
  const { rows } = await query<MessageRow>(
    `update messages set content = $2 where id = $1 returning ${SELECT}`,
    [messageId, content],
  );

  const row = rows[0];
  if (!row) throw new Error(`message ${messageId} not found`);
  return toMessage(row);
}

export async function setDiscordMessageId(messageId: string, discordMessageId: string): Promise<void> {
  await query('update messages set discord_message_id = $2 where id = $1', [messageId, discordMessageId]);
}

export async function deleteMessages(ids: readonly string[]): Promise<number> {
  if (!ids.length) return 0;
  const { rowCount } = await query('delete from messages where id = any($1)', [ids]);
  return rowCount ?? 0;
}

// for /deletemessage. rewinds the last few exchanges, taking the assistant messages
// and the user messages that prompted them, so you never end up with a leftover
// prompt that was already answered.
export async function deleteRecentAssistantTurns(
  conversationId: string,
  count: number,
): Promise<Message[]> {
  if (count < 1) return [];

  const { rows } = await query<MessageRow>(
    `select ${SELECT} from messages
     where conversation_id = $1 and role = 'assistant'
     order by seq desc
     limit $2`,
    [conversationId, count],
  );

  const oldest = rows.at(-1);
  if (!oldest) return [];

  // grab the user messages right before that reply, they're what prompted it
  const { rows: boundary } = await query<{ seq: string | null }>(
    `select min(seq)::text as seq from messages
     where conversation_id = $1
       and role = 'user'
       and seq < $2
       and seq > coalesce(
         (select max(seq) from messages
          where conversation_id = $1 and role = 'assistant' and seq < $2), 0)`,
    [conversationId, oldest.seq],
  );

  const from = boundary[0]?.seq ?? oldest.seq;

  const { rows: removed } = await query<MessageRow>(
    `delete from messages
     where conversation_id = $1 and seq >= $2
     returning ${SELECT}`,
    [conversationId, from],
  );

  return removed.map(toMessage).sort((a, b) => Number(a.seq) - Number(b.seq));
}

export async function clearHistory(conversationId: string): Promise<number> {
  const { rowCount } = await query('delete from messages where conversation_id = $1', [conversationId]);
  return rowCount ?? 0;
}
