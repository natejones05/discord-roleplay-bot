import { ChannelType, Events, type Client, type Message as DiscordMessage } from 'discord.js';
import { runtimeEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { respond, respondStreaming } from '../chat/respond.js';
import { setDiscordMessageId } from '../services/messages.js';
import { splitForDiscord } from './reply.js';
import { streamToDiscord, type StreamTarget } from './stream.js';

// always answers dms. in a server only when mentioned or when someone replies to it,
// otherwise it talks over every conversation in the channel.
async function shouldRespond(message: DiscordMessage, botId: string): Promise<boolean> {
  if (message.author.bot) return false;
  if (!message.content.trim()) return false;
  if (message.channel.type === ChannelType.DM) return true;
  if (message.mentions.users.has(botId)) return true;

  const repliedTo = message.reference?.messageId;
  if (!repliedTo) return false;

  const parent = await message.channel.messages.fetch(repliedTo).catch(() => null);
  return parent?.author.id === botId;
}

// strip the leading @bot so it doesn't end up in the prompt
function cleanContent(message: DiscordMessage, botId: string): string {
  return message.content.replace(new RegExp(`^\\s*<@!?${botId}>\\s*`), '').trim();
}

function targetFor(message: DiscordMessage): StreamTarget {
  return {
    async send(content) {
      const sent = await message.reply(content);
      return sent.id;
    },
    async edit(id, content) {
      const existing = await message.channel.messages.fetch(id);
      await existing.edit(content);
    },
  };
}

export function registerChatHandler(client: Client): void {
  client.on(Events.MessageCreate, async (message) => {
    const botId = client.user?.id;
    if (!botId) return;

    try {
      if (!(await shouldRespond(message, botId))) return;

      const text = cleanContent(message, botId);
      if (!text) return;

      if (message.channel.isSendable()) await message.channel.sendTyping().catch(() => undefined);

      const started = performance.now();
      const { streamResponses, streamEditIntervalMs } = runtimeEnv();

      let firstMessageId: string | undefined;
      let editCount = 0;

      const result = streamResponses
        ? await respondStreaming(message.author.id, text, async (chunks) => {
            const rendered = await streamToDiscord(chunks, targetFor(message), {
              intervalMs: streamEditIntervalMs,
            });

            firstMessageId = rendered.messageIds[0];
            editCount = rendered.edits;
            return rendered.text;
          })
        : await respond(message.author.id, text);

      if (!streamResponses) {
        for (const chunk of splitForDiscord(result.reply)) {
          const sent = await message.reply(chunk);
          firstMessageId ??= sent.id;
        }
      }

      logger.info('replied', {
        user: message.author.id,
        character: result.character.name,
        ms: Math.round(performance.now() - started),
        chars: result.reply.length,
        ...(streamResponses ? { edits: editCount } : {}),
      });

      if (firstMessageId) await setDiscordMessageId(result.assistantMessageId, firstMessageId);
    } catch (error) {
      logger.error('chat failed', { user: message.author.id, error });
      await message
        .reply('Something went wrong reaching the model. Try again in a moment.')
        .catch(() => undefined);
    }
  });
}
