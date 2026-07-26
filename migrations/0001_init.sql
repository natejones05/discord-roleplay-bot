-- gen_random_uuid() is built in from postgres 13 on, no pgcrypto needed

create table if not exists users (
  discord_user_id  text primary key,
  display_name     text,
  gender           text,
  message_length   text not null default 'medium'
    constraint users_message_length_check check (message_length in ('low', 'medium', 'high')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists characters (
  id             uuid primary key default gen_random_uuid(),
  owner_user_id  text not null references users (discord_user_id) on delete cascade,
  name           text not null,
  personality    text,
  instructions   text,
  is_preset      boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists characters_owner_idx on characters (owner_user_id);

create table if not exists conversations (
  id            uuid primary key default gen_random_uuid(),
  user_id       text not null references users (discord_user_id) on delete cascade,
  character_id  uuid not null references characters (id) on delete cascade,
  title         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists conversations_user_idx on conversations (user_id);

-- one active convo per user, switching flips the flag
create unique index if not exists conversations_one_active_per_user
  on conversations (user_id)
  where is_active;

create table if not exists messages (
  id                  uuid primary key default gen_random_uuid(),
  conversation_id     uuid not null references conversations (id) on delete cascade,
  role                text not null
    constraint messages_role_check check (role in ('user', 'assistant')),
  content             text not null,
  seq                 bigint not null,
  -- set when we posted it so /editmessage and /deletemessage can find the real message
  discord_message_id  text,
  created_at          timestamptz not null default now(),
  constraint messages_conversation_seq_key unique (conversation_id, seq)
);

create index if not exists messages_conversation_seq_idx on messages (conversation_id, seq);

create table if not exists memory (
  conversation_id         uuid primary key references conversations (id) on delete cascade,
  summary                 text,
  -- highest seq already in the summary
  summarized_through_seq  bigint not null default 0,
  updated_at              timestamptz not null default now()
);

create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists users_set_updated_at on users;
create trigger users_set_updated_at
  before update on users
  for each row execute function set_updated_at();

drop trigger if exists characters_set_updated_at on characters;
create trigger characters_set_updated_at
  before update on characters
  for each row execute function set_updated_at();

drop trigger if exists conversations_set_updated_at on conversations;
create trigger conversations_set_updated_at
  before update on conversations
  for each row execute function set_updated_at();

drop trigger if exists memory_set_updated_at on memory;
create trigger memory_set_updated_at
  before update on memory
  for each row execute function set_updated_at();
