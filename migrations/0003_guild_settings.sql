create table if not exists guild_settings (
  guild_id        text primary key,
  -- where action confirmations go so they stay out of the roleplay channel
  log_channel_id  text,
  updated_at      timestamptz not null default now()
);

drop trigger if exists guild_settings_set_updated_at on guild_settings;
create trigger guild_settings_set_updated_at
  before update on guild_settings
  for each row execute function set_updated_at();
