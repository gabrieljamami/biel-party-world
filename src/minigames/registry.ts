import type { MinigameDef } from './Minigame';
import type { MinigameFormat } from '../board/types';

/** All v1 minigames. Filled in as games land (M5, M7). */
export const MINIGAMES: MinigameDef[] = [];

export function registerMinigame(def: MinigameDef): void {
  if (!MINIGAMES.some((d) => d.id === def.id)) MINIGAMES.push(def);
}

export function getMinigame(id: string): MinigameDef | undefined {
  return MINIGAMES.find((d) => d.id === id);
}

export function minigamesFor(format: MinigameFormat): MinigameDef[] {
  return MINIGAMES.filter((d) => d.formats.includes(format));
}
