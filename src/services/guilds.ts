import { query } from '../db/pool.js';

// per-server settings. right now just the log channel.

export async function getLogChannel(guildId: string): Promise<string | null> {
  const { rows } = await query<{ log_channel_id: string | null }>(
    'select log_channel_id from guild_settings where guild_id = $1',
    [guildId],
  );
  return rows[0]?.log_channel_id ?? null;
}

export async function setLogChannel(guildId: string, channelId: string | null): Promise<void> {
  await query(
    `insert into guild_settings (guild_id, log_channel_id)
     values ($1, $2)
     on conflict (guild_id) do update set log_channel_id = excluded.log_channel_id`,
    [guildId, channelId],
  );
}
