import type { ClipOf } from '../assets/manifest.gen';

/** PRD §6 mapping, typed against the manifest (TDD §11.3). */
export const CHARACTER_CLIPS = {
  idle: 'Idle',
  hop: 'Jump',
  run: 'Run',
  walk: 'Walk',
  happy: 'Yes',
  wave: 'Wave',
  sad: 'No',
  hit: 'HitReact',
  dazed: 'Death',
  duck: 'Duck',
  punch: 'Punch',
  jumpUp: 'Jump',
  jumpAir: 'Jump_Idle',
  jumpLand: 'Jump_Land',
} as const satisfies Record<string, ClipOf<'Character'>>;

export type AnimState = keyof typeof CHARACTER_CLIPS;

/** States that play once and then return to the base loop. */
export const ONE_SHOT: ReadonlySet<AnimState> = new Set<AnimState>(['hit', 'dazed', 'punch', 'jumpUp', 'jumpLand', 'hop']);
