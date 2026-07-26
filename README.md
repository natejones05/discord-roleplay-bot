# Discord AI Roleplay Chatbot

A Discord bot for creating and talking to AI roleplay characters, with persistent
memory, per-user customization, and multiple saved conversations. Node + TypeScript,
Postgres for storage, and an open-source model served through an OpenAI-compatible
inference provider.

---

## Contents

- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Discord application setup](#discord-application-setup)
- [Database](#database)
- [Commands](#commands)
- [Configuration](#configuration)
- [Deploying to Railway](#deploying-to-railway)
- [Swapping the model or provider](#swapping-the-model-or-provider)
- [Project layout](#project-layout)
- [Troubleshooting](#troubleshooting)

---

## Requirements

- Node 20 or newer (the Docker image uses Node 22)
- A Postgres database, version 13 or newer — Supabase works out of the box
- A Discord application with a bot user
- An API key for the inference provider (Together AI by default)

## Quick start

```bash
npm install
cp .env.example .env
```

Fill in `.env`, then:

```bash
npm run db:up      # local Postgres in Docker, skip if using Supabase
npm run migrate    # create the schema
npm run register   # publish slash commands to Discord
npm run dev        # start with reload on change
```

## Discord application setup

1. Create an application at <https://discord.com/developers/applications>.
2. **Bot** tab: reset the token and copy it into `DISCORD_TOKEN`. Turn on the
   **Message Content Intent** under Privileged Gateway Intents — without it the bot
   cannot read messages and will fail to start with `Used disallowed intents`.
3. **General Information**: copy the Application ID into `DISCORD_CLIENT_ID`.
4. **OAuth2 → URL Generator**: select scopes `bot` and `applications.commands`, and
   permissions Send Messages, Read Message History, Embed Links, and Attach Files.
   Open the generated URL to invite the bot to a server.
5. Put that server's ID in `DISCORD_GUILD_ID` so `npm run register` scopes commands to
   it — guild commands appear instantly, global ones can take up to an hour. Leave it
   blank in production to register globally.

Re-run `npm run register` whenever a command's name, description, or options change.

## Database

Any Postgres 13+ instance works. On Supabase, copy the URI from
**Project Settings → Database → Connection string** (use the session pooler for a
long-running process) into `DATABASE_URL` and leave `DATABASE_SSL=true`.

For local development there's a compose file that runs Postgres 17 on port 54329:

```bash
npm run db:up
```

That matches the default `DATABASE_URL` in `.env.example`; set `DATABASE_SSL=false` for
it, since the container has no TLS. `npm run db:down` stops it.

`npm run migrate` applies everything in `migrations/` in filename order and records what
ran in a `schema_migrations` table, so it is safe to run repeatedly. Each migration runs
in a transaction and rolls back on failure.

To add a migration, create `migrations/000N_description.sql` — the numeric prefix
determines order.

## Commands

**Chatting.** The bot replies to any direct message, and in a server when it is
mentioned or when you reply to one of its messages. It stays silent otherwise so it
doesn't interrupt ordinary channel conversation.

| Command | What it does |
| --- | --- |
| `/character` | Show the character you're currently talking to |
| `/myname` | Set the name the character calls you |
| `/gender` | Set how the character refers to you |
| `/messagelength` | Reply length: low, medium or high |
| `/charactername` | Rename the current character |
| `/personality` | Set the character's personality, and optionally its narration style |
| `/instructions` | Extra behaviour rules the character always follows |
| `/continue` | Have the character write another message unprompted |
| `/typeforchar` | Write a line as the character, optionally continuing after |
| `/editmessage` | Regenerate the last reply, or replace it with your own text |
| `/deletemessage` | Rewind the last N exchanges |
| `/forgetchat` | Wipe the current conversation's history and memory |
| `/newchat` | Start a fresh conversation with a new character |
| `/chats` | Switch between saved conversations |
| `/deletechat` | Delete the current conversation |
| `/savepreset` | Save the current character as a reusable preset |
| `/presets` | Start a conversation from a saved preset |
| `/export` | Download the conversation as a JSON file |
| `/import` | Restore a conversation from an exported file |
| `/ping` | Gateway, database and model status |

### Narration style

`/personality` takes an optional `narration` choice:

- **italics** (default) — actions and feelings in `*asterisks*`, speech in `"quotes"`,
  each beat on its own line.
- **plain** — no markdown formatting.

The layout is enforced in code after the model responds, not merely requested in the
prompt, because models drift back to run-on paragraphs otherwise.

## Configuration

Everything lives in `.env`. See `.env.example` for the full annotated list.

| Variable | Purpose |
| --- | --- |
| `DISCORD_TOKEN` | Bot token |
| `DISCORD_CLIENT_ID` | Application ID |
| `DISCORD_GUILD_ID` | Optional. Registers commands to one server for instant updates |
| `TOGETHER_API_KEY` | Inference provider API key |
| `LLM_BASE_URL` | Provider endpoint, OpenAI-compatible |
| `LLM_MODEL` | Model id |
| `DATABASE_URL` | Postgres connection string |
| `DATABASE_SSL` | `true` for Supabase, `false` for a local container |
| `STREAM_RESPONSES` | Render replies progressively. Off by default — see below |
| `STREAM_EDIT_INTERVAL_MS` | Minimum ms between edits while streaming |
| `CONTEXT_TOKEN_BUDGET` | Tokens of history sent to the model before older turns are summarized |
| `NODE_ENV` | `development` or `production` |
| `LOG_LEVEL` | `error`, `warn`, `info` or `debug` |

### About streaming

Discord has no token streaming — the only mechanism is editing a message repeatedly.
The result flickers and leaves an `(edited)` tag on every reply, which reads worse than
a single clean message, so `STREAM_RESPONSES` defaults to `false`. The implementation is
complete and tested; set it to `true` to enable progressive rendering. Edits are
throttled by `STREAM_EDIT_INTERVAL_MS` to stay under Discord's rate limits.

### Memory and context

Recent turns are sent to the model verbatim. When the conversation grows past
`CONTEXT_TOKEN_BUDGET`, the oldest turns are folded into a rolling summary stored in the
`memory` table and dropped from the live window. A watermark ensures no turn is
summarized twice. Summarization happens after the reply is sent, so it never slows a
response down.

## Deploying to Railway

The bot is a worker, not a web service — it opens an outbound connection to Discord and
listens on no port, so there is nothing to expose and no domain to configure.

### 1. Create the service

Push this project to a GitHub repository, then in Railway: **New Project → Deploy from
GitHub repo** and select it. Railway detects the `Dockerfile` and builds from it.

### 2. Add a database

**New → Database → Add PostgreSQL** in the same project. Railway creates a
`DATABASE_URL` you can reference from the bot service.

### 3. Set variables

On the bot service, under **Variables**:

```
DISCORD_TOKEN=...
DISCORD_CLIENT_ID=...
DISCORD_GUILD_ID=            # leave empty so commands register globally
TOGETHER_API_KEY=...
LLM_BASE_URL=https://api.together.xyz/v1
LLM_MODEL=meta-llama/Llama-3.3-70B-Instruct-Turbo
DATABASE_URL=${{Postgres.DATABASE_URL}}
DATABASE_SSL=false
NODE_ENV=production
LOG_LEVEL=info
```

`${{Postgres.DATABASE_URL}}` is a Railway variable reference — it wires the database in
without copying credentials around.

**`DATABASE_SSL` matters here.** Over Railway's private network (`*.railway.internal`)
set it to `false`. If you connect through the public proxy instead, set it to `true`.
Getting this wrong shows up as `ECONNRESET` at startup.

### 4. Run migrations on each deploy

Under **Settings → Deploy → Pre-Deploy Command**:

```bash
node dist/db/migrate.js && node dist/scripts/register-commands.js
```

This runs after the build and before the new version goes live. Both commands are
idempotent, so running them on every deploy is harmless — migrations skip what is
already applied, and command registration overwrites with the same definitions. If a
migration fails the deploy stops and the old version keeps running.

### 5. Check the service stays awake

If **App Sleeping** (or serverless idling) is enabled, disable it for this service. The
bot receives no inbound HTTP, so it looks idle by that measure — but sleeping closes the
Discord gateway connection and the bot silently stops responding.

### Afterwards

Deploys happen automatically on push to the tracked branch. Logs are under the service's
**Deployments** tab. Restarting or redeploying is safe at any time; the bot shuts down
cleanly on `SIGTERM` and no conversation state lives in the container.

### Costs

Railway's Hobby plan is $5/month including $5 of usage, then charges for RAM, vCPU and
egress beyond that. This bot idles small, so expect roughly $5–10/month including the
database.

### Deploying anywhere else

Nothing here is Railway-specific — it is a standard Docker image. On a plain VPS:

```bash
docker build -t roleplay-bot .
docker run --rm --env-file .env roleplay-bot node dist/db/migrate.js
docker run --rm --env-file .env roleplay-bot node dist/scripts/register-commands.js
docker run -d --name roleplay-bot --restart unless-stopped --env-file .env roleplay-bot
```

`docker-compose.yml` in this repo starts a local Postgres if you would rather host the
database on the same machine — point `DATABASE_URL` at it and set `DATABASE_SSL=false`.

## Swapping the model or provider

The provider sits behind a small interface (`src/llm/provider.ts`), and the Together
implementation targets the standard OpenAI `/chat/completions` shape. Any provider
speaking that protocol works with no code change:

```bash
# Fireworks
LLM_BASE_URL=https://api.fireworks.ai/inference/v1
TOGETHER_API_KEY=<fireworks key>
LLM_MODEL=accounts/fireworks/models/llama-v3p3-70b-instruct
```

To change only the model, edit `LLM_MODEL` and restart. Model availability varies by
provider — on Together, note that many catalogue models require a paid dedicated
endpoint rather than pay-per-token serverless access.

The default is `meta-llama/Llama-3.3-70B-Instruct-Turbo`, chosen after testing several
serverless models for roleplay quality and refusal behaviour on dark or morally complex
scenes.

## Project layout

```
migrations/           SQL migrations, applied in filename order
src/
  chat/               turn orchestration, memory summarization, reply formatting,
                      conversation export/import
  commands/           one module per group of slash commands, plus the registry
  config/             environment loading, logging, default character
  db/                 connection pool and migration runner
  discord/            gateway client, chat handler, embeds, message splitting
  llm/                provider interface and the OpenAI-compatible client
  prompt/             system prompt, context assembly, narration directives
  services/           database access — one module per table, no SQL outside these
  index.ts            entrypoint
```

Services own their tables and command handlers never write SQL directly.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Run with reload on change |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled build |
| `npm test` | Run the test suite (needs a reachable database) |
| `npm run typecheck` | Types only, no output |
| `npm run migrate` | Apply pending migrations |
| `npm run register` | Publish slash commands to Discord |
| `npm run db:up` / `db:down` | Local Postgres via Docker |

## Troubleshooting

**`Used disallowed intents` on startup** — Message Content Intent is off. Turn it on in
the Discord developer portal under Bot → Privileged Gateway Intents.

**Slash commands don't appear** — run `npm run register`. With `DISCORD_GUILD_ID` set
they appear immediately in that server; globally they can take up to an hour.

**`Missing env: ...`** — the named variables are absent from `.env`. Config is validated
per task, so `npm run migrate` only requires database variables.

**`ECONNRESET` connecting to the database** — usually a TLS mismatch. Use
`DATABASE_SSL=true` for Supabase and `false` for a plain local container. Also check
nothing else is bound to the same port.

**The bot ignores messages in a server** — by design it only answers when mentioned or
when you reply to one of its messages. Direct messages always get a reply.

**Replies are slow** — check `/ping` for the active model. Larger models are slower;
`LLM_MODEL` is swappable without code changes.
