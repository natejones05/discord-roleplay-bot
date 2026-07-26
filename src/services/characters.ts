import { query } from '../db/pool.js';
import { DEFAULT_NARRATION_STYLE, type NarrationStyle } from '../prompt/narration.js';

export interface Character {
  id: string;
  ownerUserId: string;
  name: string;
  personality: string | null;
  instructions: string | null;
  narrationStyle: NarrationStyle;
  isPreset: boolean;
}

interface CharacterRow {
  id: string;
  owner_user_id: string;
  name: string;
  personality: string | null;
  instructions: string | null;
  narration_style: NarrationStyle;
  is_preset: boolean;
}

const SELECT = `id, owner_user_id, name, personality, instructions, narration_style, is_preset`;

function toCharacter(row: CharacterRow): Character {
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    name: row.name,
    personality: row.personality,
    instructions: row.instructions,
    narrationStyle: row.narration_style,
    isPreset: row.is_preset,
  };
}

export interface NewCharacter {
  ownerUserId: string;
  name: string;
  personality?: string | null;
  instructions?: string | null;
  narrationStyle?: NarrationStyle;
  isPreset?: boolean;
}

export async function createCharacter(input: NewCharacter): Promise<Character> {
  const { rows } = await query<CharacterRow>(
    `insert into characters (owner_user_id, name, personality, instructions, narration_style, is_preset)
     values ($1, $2, $3, $4, $5, $6)
     returning ${SELECT}`,
    [
      input.ownerUserId,
      input.name,
      input.personality ?? null,
      input.instructions ?? null,
      input.narrationStyle ?? DEFAULT_NARRATION_STYLE,
      input.isPreset ?? false,
    ],
  );

  const row = rows[0];
  if (!row) throw new Error('character insert returned nothing');
  return toCharacter(row);
}

export async function getCharacter(id: string): Promise<Character | null> {
  const { rows } = await query<CharacterRow>(`select ${SELECT} from characters where id = $1`, [id]);
  return rows[0] ? toCharacter(rows[0]) : null;
}

export async function listCharacters(ownerUserId: string): Promise<Character[]> {
  const { rows } = await query<CharacterRow>(
    `select ${SELECT} from characters where owner_user_id = $1 order by created_at`,
    [ownerUserId],
  );
  return rows.map(toCharacter);
}

export async function listPresets(ownerUserId: string): Promise<Character[]> {
  const { rows } = await query<CharacterRow>(
    `select ${SELECT} from characters where owner_user_id = $1 and is_preset order by name`,
    [ownerUserId],
  );
  return rows.map(toCharacter);
}

const COLUMNS = {
  name: 'name',
  personality: 'personality',
  instructions: 'instructions',
  narrationStyle: 'narration_style',
} as const;

export type CharacterPatch = Partial<{
  name: string;
  personality: string | null;
  instructions: string | null;
  narrationStyle: NarrationStyle;
}>;

export async function updateCharacter(id: string, patch: CharacterPatch): Promise<Character> {
  const entries = Object.entries(patch).filter(([key]) => key in COLUMNS) as [
    keyof typeof COLUMNS,
    string | null,
  ][];

  if (!entries.length) {
    const character = await getCharacter(id);
    if (!character) throw new Error(`character ${id} not found`);
    return character;
  }

  const assignments = entries.map(([key], i) => `${COLUMNS[key]} = $${i + 2}`).join(', ');
  const values = entries.map(([, value]) => value);

  const { rows } = await query<CharacterRow>(
    `update characters set ${assignments} where id = $1 returning ${SELECT}`,
    [id, ...values],
  );

  const row = rows[0];
  if (!row) throw new Error(`character ${id} not found`);
  return toCharacter(row);
}

// makes a working copy, the preset itself stays untouched
export async function cloneFromPreset(presetId: string, ownerUserId: string): Promise<Character> {
  const preset = await getCharacter(presetId);
  if (!preset) throw new Error(`preset ${presetId} not found`);

  return createCharacter({
    ownerUserId,
    name: preset.name,
    personality: preset.personality,
    instructions: preset.instructions,
    narrationStyle: preset.narrationStyle,
    isPreset: false,
  });
}
