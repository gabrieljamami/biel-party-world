/**
 * Grab / hold (all minigames with bodies). Pure TS, no three.js.
 * C grabs the nearest grabbable rival in reach; the held player can't move or act and is carried in
 * front of the holder (who walks slower and can't jump). The hold ends after `holdSec`, when the held
 * player mashes free (A/B/C), or when the holder presses C again (a short throw).
 * Indices are participant indices (same order as the game's bodies array).
 */
import type { PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import type { Body } from './physics';

export const GRAB = {
  reach: 1.15, // centre distance (plus both radii) to grab
  holdSec: 0.2,
  mashCut: 0.12, // each A/B/C press by the held player shortens the hold
  cooldownSec: 1.4,
  immuneSec: 1.0, // after being released
  holderSpeed: 0.7, // speed multiplier while carrying
  carry: 0.8, // held body distance in front of the holder
  throwKnock: 7,
};

export type GrabEvent = { kind: 'grab'; by: number; target: number } | { kind: 'release'; by: number; target: number; thrown: boolean };

export interface GrabState {
  holding: number[]; // index held by i, -1 none
  heldBy: number[]; // index holding i, -1 none
  t: number[]; // seconds left of the hold (on the held index)
  cd: number[];
  immune: number[];
  events: GrabEvent[];
}

export function makeGrab(n: number): GrabState {
  return {
    holding: Array.from({ length: n }, () => -1),
    heldBy: Array.from({ length: n }, () => -1),
    t: Array.from({ length: n }, () => 0),
    cd: Array.from({ length: n }, () => 0),
    immune: Array.from({ length: n }, () => 0),
    events: [],
  };
}

export const isHeld = (g: GrabState, i: number): boolean => g.heldBy[i]! >= 0;
export const isHolding = (g: GrabState, i: number): boolean => g.holding[i]! >= 0;

/** Movement for participant i this tick, after grab rules (move is world x/z, already from input). */
export function grabMove(
  g: GrabState,
  i: number,
  inp: Readonly<PlayerInput>,
  jumpBtn: 'a' | 'b' = 'a',
): { x: number; z: number; jump: boolean; speedK: number } {
  if (isHeld(g, i)) return { x: 0, z: 0, jump: false, speedK: 1 };
  if (isHolding(g, i)) return { x: inp.move.x, z: -inp.move.y, jump: false, speedK: GRAB.holderSpeed };
  return { x: inp.move.x, z: -inp.move.y, jump: inp[jumpBtn].pressed, speedK: 1 };
}

function release(g: GrabState, bodies: Body[], holder: number, thrown: boolean): void {
  const target = g.holding[holder]!;
  if (target < 0) return;
  g.holding[holder] = -1;
  g.heldBy[target] = -1;
  g.t[target] = 0;
  g.cd[holder] = GRAB.cooldownSec;
  g.immune[target] = GRAB.immuneSec;
  if (thrown) {
    const b = bodies[holder]!;
    const o = bodies[target]!;
    o.kx = Math.sin(b.facing) * GRAB.throwKnock;
    o.kz = Math.cos(b.facing) * GRAB.throwKnock;
    o.vy = Math.max(o.vy, 4);
    o.grounded = false;
  }
  g.events.push({ kind: 'release', by: holder, target, thrown });
}

/**
 * Before bodies move: timers, escapes, throws and new grabs.
 * `active(i)`: i is still playing (alive, not eliminated). `canGrab(i, j)`: i may grab j (rivals).
 */
export function grabUpdate(
  g: GrabState,
  bodies: Body[],
  inputs: readonly Readonly<PlayerInput>[],
  dt: number,
  canGrab: (i: number, j: number) => boolean,
  active: (i: number) => boolean,
): void {
  const n = bodies.length;
  for (let i = 0; i < n; i++) {
    g.cd[i] = Math.max(0, g.cd[i]! - dt);
    g.immune[i] = Math.max(0, g.immune[i]! - dt);
  }
  // existing holds
  for (let i = 0; i < n; i++) {
    const j = g.holding[i]!;
    if (j < 0) continue;
    if (!active(i) || !active(j) || bodies[i]!.stun > 0) {
      release(g, bodies, i, false);
      continue;
    }
    const inpJ = inputs[j];
    g.t[j]! -= dt;
    if (inpJ && (inpJ.a.pressed || inpJ.b.pressed || inpJ.c.pressed)) g.t[j]! -= GRAB.mashCut;
    if (g.t[j]! <= 0) release(g, bodies, i, false);
    else if (inputs[i]?.c.pressed) release(g, bodies, i, true);
  }
  // new grabs (slot order: deterministic)
  for (let i = 0; i < n; i++) {
    const inp = inputs[i];
    if (!inp?.c.pressed || g.cd[i]! > 0 || isHeld(g, i) || isHolding(g, i) || !active(i)) continue;
    const b = bodies[i]!;
    if (b.stun > 0 || !b.grounded) continue;
    let best = -1;
    let bestD = Infinity;
    for (let j = 0; j < n; j++) {
      if (j === i || !active(j) || !canGrab(i, j) || isHeld(g, j) || isHolding(g, j) || g.immune[j]! > 0) continue;
      const o = bodies[j]!;
      if (Math.abs(o.y - b.y) > 0.8) continue;
      const d = Math.hypot(o.x - b.x, o.z - b.z);
      if (d <= GRAB.reach + b.r + o.r && d < bestD) {
        best = j;
        bestD = d;
      }
    }
    if (best < 0) {
      g.cd[i] = 0.3; // whiff
      continue;
    }
    g.holding[i] = best;
    g.heldBy[best] = i;
    g.t[best] = GRAB.holdSec;
    const o = bodies[best]!;
    b.facing = Math.atan2(o.x - b.x, o.z - b.z);
    g.events.push({ kind: 'grab', by: i, target: best });
  }
}

/** After bodies move (and after separateBodies): carry held bodies in front of their holder. */
export function grabPin(g: GrabState, bodies: Body[]): void {
  for (let i = 0; i < bodies.length; i++) {
    const j = g.holding[i]!;
    if (j < 0) continue;
    const b = bodies[i]!;
    const o = bodies[j]!;
    o.x = b.x + Math.sin(b.facing) * GRAB.carry;
    o.z = b.z + Math.cos(b.facing) * GRAB.carry;
    o.y = b.y;
    o.vx = o.vz = o.vy = 0;
    o.kx = o.kz = 0;
    o.grounded = b.grounded;
    o.facing = b.facing + Math.PI;
  }
}

/** Drop every hold (game over, eliminations handled by the game). */
export function grabReleaseAll(g: GrabState, bodies: Body[]): void {
  for (let i = 0; i < bodies.length; i++) if (g.holding[i]! >= 0) release(g, bodies, i, false);
}

const GRAB_CHANCE: Record<Difficulty, number> = { easy: 0.012, normal: 0.03, hard: 0.06 };
const MASH: Record<Difficulty, number> = { easy: 0.08, normal: 0.15, hard: 0.25 };

/**
 * CPU layer for any game: mash free when held, sometimes grab a rival in reach.
 * `prefer(j)` (optional) scales the urge to grab j (e.g. rivals near a hazard).
 */
export function cpuGrab(
  g: GrabState | undefined,
  bodies: readonly Body[],
  i: number,
  out: PlayerInput,
  d: Difficulty,
  rng: Rng,
  canGrab: (i: number, j: number) => boolean,
  active: (j: number) => boolean = () => true,
): PlayerInput {
  if (!g) return out;
  if (isHeld(g, i)) {
    out.move.x = out.move.y = 0;
    const on = rng.chance(MASH[d]);
    out.a.down = out.a.pressed = on;
    return out;
  }
  if (isHolding(g, i)) return out;
  if (g.cd[i]! > 0) return out;
  const b = bodies[i];
  if (!b || !b.grounded) return out;
  for (let j = 0; j < bodies.length; j++) {
    if (j === i || !active(j) || !canGrab(i, j) || isHeld(g, j) || g.immune[j]! > 0) continue;
    const o = bodies[j]!;
    if (Math.hypot(o.x - b.x, o.z - b.z) > GRAB.reach + b.r + o.r - 0.15) continue;
    if (rng.chance(GRAB_CHANCE[d])) {
      out.c.down = out.c.pressed = true;
      // don't jump on the same tick (jump is disabled while holding anyway)
      out.a.down = out.a.pressed = false;
    }
    break;
  }
  return out;
}

/** canGrab for team formats: rivals only (team[i] null = free-for-all). */
export function rivals(team: readonly (number | null)[]): (i: number, j: number) => boolean {
  return (i, j) => team[i] === null || team[i] !== team[j];
}
