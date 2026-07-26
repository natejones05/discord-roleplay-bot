import { DEFAULT_CHARACTER, DEFAULT_CONVERSATION_TITLE } from '../config/defaults.js';
import { query, withTransaction } from '../db/pool.js';
import { createCharacter } from './characters.js';
import { ensureUser } from './users.js';

export interface Conversation {
  id: string;
  userId: string;
  characterId: string;
  title: string | null;
  isActive: boolean;
}

interface ConversationRow {
  id: string;
  user_id: string;
  character_id: string;
  title: string | null;
  is_active: boolean;
}

const SELECT = 'id, user_id, character_id, title, is_active';

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    userId: row.user_id,
    characterId: row.character_id,
    title: row.title,
    isActive: row.is_active,
  };
}

export async function getActive(userId: string): Promise<Conversation | null> {
  const { rows } = await query<ConversationRow>(
    `select ${SELECT} from conversations where user_id = $1 and is_active`,
    [userId],
  );
  return rows[0] ? toConversation(rows[0]) : null;
}

export async function listConversations(userId: string): Promise<Conversation[]> {
  const { rows } = await query<ConversationRow>(
    `select ${SELECT} from conversations where user_id = $1 order by created_at desc`,
    [userId],
  );
  return rows.map(toConversation);
}

export interface NewConversation {
  userId: string;
  characterId: string;
  title?: string | null;
}

// creates a convo and makes it active. the partial unique index only allows one
// active row per user so we have to deactivate the old one first.
export async function createConversation(input: NewConversation): Promise<Conversation> {
  return withTransaction(async (client) => {
    await client.query('update conversations set is_active = false where user_id = $1 and is_active', [
      input.userId,
    ]);

    const { rows } = await client.query<ConversationRow>(
      `insert into conversations (user_id, character_id, title, is_active)
       values ($1, $2, $3, true)
       returning ${SELECT}`,
      [input.userId, input.characterId, input.title ?? DEFAULT_CONVERSATION_TITLE],
    );

    const row = rows[0];
    if (!row) throw new Error('conversation insert returned nothing');
    return toConversation(row);
  });
}

export async function setActive(userId: string, conversationId: string): Promise<Conversation> {
  return withTransaction(async (client) => {
    const owned = await client.query('select 1 from conversations where id = $1 and user_id = $2', [
      conversationId,
      userId,
    ]);
    if (!owned.rowCount) throw new Error(`conversation ${conversationId} does not belong to ${userId}`);

    await client.query('update conversations set is_active = false where user_id = $1 and is_active', [
      userId,
    ]);

    const { rows } = await client.query<ConversationRow>(
      `update conversations set is_active = true where id = $1 returning ${SELECT}`,
      [conversationId],
    );

    const row = rows[0];
    if (!row) throw new Error(`conversation ${conversationId} not found`);
    return toConversation(row);
  });
}

// first message ever, they haven't set anything up, so give them a character and convo
export async function ensureActive(userId: string): Promise<Conversation> {
  const existing = await getActive(userId);
  if (existing) return existing;

  await ensureUser(userId);

  const character = await createCharacter({
    ownerUserId: userId,
    name: DEFAULT_CHARACTER.name,
    personality: DEFAULT_CHARACTER.personality,
    instructions: DEFAULT_CHARACTER.instructions,
    narrationStyle: DEFAULT_CHARACTER.narrationStyle,
  });

  return createConversation({ userId, characterId: character.id, title: DEFAULT_CONVERSATION_TITLE });
}

export async function renameConversation(conversationId: string, title: string): Promise<Conversation> {
  const { rows } = await query<ConversationRow>(
    `update conversations set title = $2 where id = $1 returning ${SELECT}`,
    [conversationId, title],
  );

  const row = rows[0];
  if (!row) throw new Error(`conversation ${conversationId} not found`);
  return toConversation(row);
}

export async function deleteConversation(conversationId: string): Promise<void> {
  await query('delete from conversations where id = $1', [conversationId]);
}
