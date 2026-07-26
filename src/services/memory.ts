import { query } from '../db/pool.js';

export interface Memory {
  conversationId: string;
  summary: string | null;
  summarizedThroughSeq: string;
}

interface MemoryRow {
  conversation_id: string;
  summary: string | null;
  summarized_through_seq: string;
}

const SELECT = 'conversation_id, summary, summarized_through_seq';

function toMemory(row: MemoryRow): Memory {
  return {
    conversationId: row.conversation_id,
    summary: row.summary,
    summarizedThroughSeq: row.summarized_through_seq,
  };
}

export async function getMemory(conversationId: string): Promise<Memory | null> {
  const { rows } = await query<MemoryRow>(`select ${SELECT} from memory where conversation_id = $1`, [
    conversationId,
  ]);
  return rows[0] ? toMemory(rows[0]) : null;
}

export async function saveSummary(
  conversationId: string,
  summary: string,
  summarizedThroughSeq: string,
): Promise<Memory> {
  const { rows } = await query<MemoryRow>(
    `insert into memory (conversation_id, summary, summarized_through_seq)
     values ($1, $2, $3)
     on conflict (conversation_id) do update
       set summary = excluded.summary,
           summarized_through_seq = excluded.summarized_through_seq
     returning ${SELECT}`,
    [conversationId, summary, summarizedThroughSeq],
  );

  const row = rows[0];
  if (!row) throw new Error('memory upsert returned nothing');
  return toMemory(row);
}

export async function clearMemory(conversationId: string): Promise<void> {
  await query('delete from memory where conversation_id = $1', [conversationId]);
}
