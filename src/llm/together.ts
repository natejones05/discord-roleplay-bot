import { llmEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { LLMError, type ChatMessage, type ChatOptions, type LLMProvider } from './provider.js';

// works with any openai-compatible /chat/completions endpoint. together, fireworks,
// groq, self-hosted vllm. only the base url and key change.

interface Choice {
  message?: { content?: string };
  delta?: { content?: string };
  finish_reason?: string | null;
}

interface CompletionResponse {
  choices?: Choice[];
  error?: { message?: string };
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export class OpenAICompatibleProvider implements LLMProvider {
  readonly model: string;

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    model: string,
  ) {
    this.model = model;
  }

  private async post(body: unknown, signal?: AbortSignal): Promise<Response> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new LLMError(
        `provider returned ${response.status}: ${detail.slice(0, 300)}`,
        response.status,
        RETRYABLE_STATUS.has(response.status),
      );
    }

    return response;
  }

  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<string> {
    const started = performance.now();

    const response = await this.post(
      {
        model: this.model,
        messages,
        max_tokens: opts.maxTokens ?? 512,
        temperature: opts.temperature ?? 0.85,
      },
      opts.signal,
    );

    const payload = (await response.json()) as CompletionResponse;
    const content = payload.choices?.[0]?.message?.content;

    if (typeof content !== 'string') {
      throw new LLMError(payload.error?.message ?? 'provider returned no content');
    }

    logger.debug('llm chat', {
      ms: Math.round(performance.now() - started),
      chars: content.length,
      model: this.model,
    });

    return content;
  }

  async *streamChat(messages: ChatMessage[], opts: ChatOptions = {}): AsyncIterable<string> {
    const response = await this.post(
      {
        model: this.model,
        messages,
        max_tokens: opts.maxTokens ?? 512,
        temperature: opts.temperature ?? 0.85,
        stream: true,
      },
      opts.signal,
    );

    if (!response.body) throw new LLMError('provider returned no stream body');

    const decoder = new TextDecoder();
    let buffer = '';

    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });

      // sse frames are split by a blank line, and one frame can span chunks
      let split = buffer.indexOf('\n\n');
      while (split !== -1) {
        const frame = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        split = buffer.indexOf('\n\n');

        for (const line of frame.split('\n')) {
          if (!line.startsWith('data:')) continue;

          const data = line.slice(5).trim();
          if (data === '[DONE]') return;

          try {
            const parsed = JSON.parse(data) as CompletionResponse;
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) yield delta;
          } catch {
            logger.warn('unparseable stream frame', { data: data.slice(0, 120) });
          }
        }
      }
    }
  }
}

let provider: LLMProvider | undefined;

export function getProvider(): LLMProvider {
  if (!provider) {
    const { baseUrl, apiKey, model } = llmEnv();
    provider = new OpenAICompatibleProvider(baseUrl, apiKey, model);
  }
  return provider;
}

// lets tests run the chat loop without hitting the network
export function setProvider(next: LLMProvider | undefined): void {
  provider = next;
}
