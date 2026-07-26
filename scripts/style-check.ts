// Dev utility: prints a real model reply so the narration formatting can be eyeballed.
// Run with: npx tsx scripts/style-check.ts
import { formatReply } from '../src/chat/format.js';
import { DEFAULT_CHARACTER } from '../src/config/defaults.js';
import { getProvider } from '../src/llm/together.js';
import { buildSystemPrompt } from '../src/prompt/system.js';
import type { Character } from '../src/services/characters.js';
import type { UserSettings } from '../src/services/users.js';

const character: Character = {
  id: 'x',
  ownerUserId: 'x',
  name: DEFAULT_CHARACTER.name,
  personality: DEFAULT_CHARACTER.personality,
  instructions: DEFAULT_CHARACTER.instructions,
  narrationStyle: 'italics',
  isPreset: false,
};

const user: UserSettings = {
  discordUserId: 'x',
  displayName: 'Nate',
  gender: 'male',
  messageLength: 'medium',
};

const prompts = ['your cute', 'what are you doing right now?', 'tell me about your day'];

for (const text of prompts) {
  const raw = await getProvider().chat(
    [
      { role: 'system', content: buildSystemPrompt(character, user) },
      { role: 'user', content: text },
    ],
    { maxTokens: 350 },
  );

  const reply = formatReply(raw, character.narrationStyle);
  const beats = reply.match(/\*[^*]+\*/g) ?? [];
  const longest = Math.max(0, ...beats.map((b) => b.length));

  console.log(`\n--- "${text}" ---`);
  console.log(reply);
  console.log(
    `\n[${beats.length} italic beats, longest ${longest} chars, ${reply.split('\n').filter(Boolean).length} lines]`,
  );
}
