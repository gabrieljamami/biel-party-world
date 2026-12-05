import type { AssetId } from '../assets/manifest.gen';

/**
 * Playable characters. Every character shares the bunny's skeleton and clips, so it can play any
 * CHARACTER_CLIPS state. The slot colour is still the player's identity: it recolours the
 * character's `Main` / `Main2` materials (the bunny's suit, a person's shirt).
 * People are built from `people/<id>/` references by scripts/people/*.ts (npm run assets).
 */
export type CharacterId = 'bunny' | 'biel';

export interface CharacterDef {
  id: CharacterId;
  /** Shown in the setup screen. */
  label: string;
  /** Default player name; null = the colour's bunny name (Bloo, Pip...). */
  name: string | null;
  asset: AssetId;
  /** Bunnies wear the colour's accessory (star, fruit, heart). */
  accessories: boolean;
}

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  bunny: { id: 'bunny', label: 'Coelho', name: null, asset: 'Character', accessories: true },
  biel: { id: 'biel', label: 'Biel', name: 'Biel', asset: 'Biel', accessories: false },
};

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];
