/** Shared pure helpers for minigame logic (no three.js). */
import type { MinigameResult } from '../../board/types';
import type { PlayerInput } from '../../core/input-types';
import { emptyInput } from '../../core/input-types';
import type { AABB, Body } from './physics';

/** Placements from per-slot scores; higher is better. Ties share a rank. */
export function placementsByScore(slots: number[], score: (slot: number) => number): MinigameResult {
  const sorted = slots.slice().sort((a, b) => score(b) - score(a) || a - b);
  const placements: number[][] = [];
  for (const s of sorted) {
    const last = placements[placements.length - 1];
    if (last && score(last[0]!) === score(s)) last.push(s);
    else placements.push([s]);
  }
  return { placements, winners: placements[0]?.slice() ?? [] };
}

/** Team result: the winning team first. */
export function teamResult(teams: [number[], number[]], aWins: boolean): MinigameResult {
  const win = aWins ? teams[0] : teams[1];
  const lose = aWins ? teams[1] : teams[0];
  return { placements: [win.slice(), lose.slice()], winners: win.slice() };
}

/** World move vector from input (screen up = −Z). */
export function inputMove(i: Readonly<PlayerInput>): { x: number; z: number } {
  return { x: i.move.x, z: -i.move.y };
}

/** CPU helper: input that walks a body towards (x,z); returns zero inside `stop`. */
export function seek(b: Pick<Body, 'x' | 'z'>, x: number, z: number, stop = 0.15): PlayerInput {
  const out = emptyInput();
  const dx = x - b.x;
  const dz = z - b.z;
  const d = Math.hypot(dx, dz);
  if (d < stop) return out;
  const k = Math.min(1, d / 0.8);
  out.move.x = (dx / d) * k;
  out.move.y = (-dz / d) * k;
  return out;
}

/**
 * CPU helper: jump when the move direction runs into a box whose top is within a jump (climb crates,
 * hop onto bridges). `maxRise` is how far above the feet a top may be.
 */
export function hopOver(out: PlayerInput, me: Pick<Body, 'x' | 'y' | 'z' | 'r' | 'grounded'>, boxes: readonly AABB[], maxRise = 1.9): PlayerInput {
  const mx = out.move.x;
  const mz = -out.move.y;
  const len = Math.hypot(mx, mz);
  if (len < 0.3 || !me.grounded) return out;
  for (const look of [0.5, 1.0]) {
    const px = me.x + (mx / len) * look;
    const pz = me.z + (mz / len) * look;
    for (const b of boxes) {
      if (px < b.minX - me.r || px > b.maxX + me.r || pz < b.minZ - me.r || pz > b.maxZ + me.r) continue;
      const rise = b.maxY - me.y;
      if (rise > 0.1 && rise <= maxRise) return press(out, 'a');
    }
  }
  return out;
}

export function press(out: PlayerInput, which: 'a' | 'b' | 'c' = 'a'): PlayerInput {
  out[which].pressed = true;
  out[which].down = true;
  return out;
}

/** Spawn positions on a ring. */
export function ringSpawn(n: number, radius: number, i: number): { x: number; z: number } {
  const a = (i / n) * Math.PI * 2 + Math.PI / 4;
  return { x: Math.cos(a) * radius, z: Math.sin(a) * radius };
}
