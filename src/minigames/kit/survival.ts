/** Shared pure helpers for elimination games. */
import type { MinigameResult } from '../../board/types';
import { placementsByScore } from './common';

/** outAt[i] = tick eliminated or -1 if alive; survivors share first place. */
export function survivalResult(slots: number[], outAt: number[]): MinigameResult {
  return placementsByScore(slots, (slot) => {
    const t = outAt[slots.indexOf(slot)]!;
    return t < 0 ? Number.MAX_SAFE_INTEGER : t;
  });
}

/** Angle difference in (-π, π]. */
export function angDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
