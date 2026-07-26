export const NARRATION_STYLES = ['italics', 'plain'] as const;
export type NarrationStyle = (typeof NARRATION_STYLES)[number];

export const DEFAULT_NARRATION_STYLE: NarrationStyle = 'italics';

// single asterisks are discord's italics, so these show up styled in chat
const DIRECTIVES: Record<NarrationStyle, string> = {
  italics: [
    'Format every reply as roleplay prose:',
    '- Wrap actions, gestures, and feelings in single asterisks so they render in italics.',
    '- Put spoken words in double quotes, outside the asterisks.',
    '- Keep each italic beat SHORT: one brief sentence. Never chain several actions together with commas.',
    '- Put every beat and every line of dialogue on its own line, separated by a blank line.',
    '- Use at most two or three italic beats in a reply. Dialogue should carry most of it.',
    '',
    'Write like this:',
    '*She glances away, cheeks warm.*',
    '',
    '"Oh, stop it."',
    '',
    '*A slow smile creeps in.*',
    '',
    '"So what makes you say that?"',
    '',
    'Not like this:',
    '*She looked away for a moment, a shy smile spreading across her face, before turning back with a playful glint in her eye* "Oh, stop it," *she said, her voice light and teasing, as she added* "but I like the compliment"',
    '',
    'Never wrap an entire reply in asterisks, and never put quotes inside them.',
  ].join('\n'),

  plain: 'Write replies as plain prose. Do not use asterisks or other markdown for emphasis.',
};

export function narrationDirective(style: NarrationStyle): string {
  return DIRECTIVES[style];
}

export function isNarrationStyle(value: string): value is NarrationStyle {
  return (NARRATION_STYLES as readonly string[]).includes(value);
}
