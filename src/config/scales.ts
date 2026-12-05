import type { AssetId } from '../assets/manifest.gen';

/** Per-asset world scale (TDD §9.5). Never scatter scale literals elsewhere. */
export const SCALES: Partial<Record<AssetId, number>> = {
  Character: 0.42,
  Biel: 0.42,
  Enemy: 0.9,
  Skull: 0.9,
  Crab: 0.8,
  Bee: 0.8,
  Tower: 0.32,
  Tree: 0.4,
  Tree_Fruit: 0.4,
  Bush: 0.35,
  Bush_Fruit: 0.35,
  Rock_1: 0.5,
  Rock_2: 0.5,
  Coin: 0.4,
  Star: 0.6,
  Chest: 0.5,
  Cannon: 0.5,
  Door: 0.6,
  Bouncer: 0.6,
  Lever: 0.8,
  Hazard_SpikeTrap: 1.0,
  Plant_Small: 0.6,
  Plant_Large: 0.6,
  Goal_Flag: 0.8,
  Arrow_Side: 0.7,
  Arrow_Up: 0.7,
  Heart: 0.5,
  Key: 0.5,
  Thunder: 0.5,
  Gem_Pink: 0.5,
  Bomb: 0.5,
  Cannonball: 0.45,
  Pipe_End: 0.8,
  SpikyBall: 0.6,
  Fruit: 0.5,
};

export function scaleOf(id: AssetId): number {
  return SCALES[id] ?? 1;
}

/** Thin, single-plane assets that must stay double-sided (verified in the asset viewer, M0). */
export const DOUBLE_SIDED_IDS: ReadonlySet<AssetId> = new Set<AssetId>([
  'Cube_Grass_Center_Tall',
  'Cube_Grass_SideCenter_Tall',
  'Cube_Grass_Bottom_Tall',
  'Cube_Dirt_Center_Tall',
  'Heart_Outline',
  'Star_Outline',
  'Arrow',
  'Cloud_1',
  'Cloud_2',
  'Cloud_3',
]);
