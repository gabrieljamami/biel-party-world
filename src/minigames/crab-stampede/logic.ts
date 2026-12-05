/**
 * Crab Stampede (PRD §5.2 #9, team vs team): waves of crabs sweep across 5 lanes. A crab hit
 * eliminates the player (jumping over one is possible). Rivals can be grabbed and held in a crab's
 * path. The game ends after 40 s, when only one player is left, or when a whole team is out; the
 * team with the most survivors wins. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, rivals, type GrabState } from '../kit/grab';
import { teamResult } from '../kit/common';
import type { MinigameResult } from '../../board/types';

export const CS2 = {
  lanes: 5,
  laneW: 2,
  halfX: 7,
  spawnX: 9.5,
  crabHalfX: 0.7,
  crabHalfZ: 0.45,
  crabTop: 0.8,
  maxCrabs: 12,
  firstWave: 70,
  intervalStart: 150,
  intervalEnd: 80,
  speedStart: 3.8,
  speedEnd: 7.2,
  durationTicks: 40 * 60,
};
export const CS2_HALF_Z = (CS2.lanes * CS2.laneW) / 2;

export interface Crab {
  lane: number;
  x: number;
  dir: 1 | -1;
  speed: number;
}
export type CrabEvent = { kind: 'out'; slot: number } | { kind: 'wave' };

export interface CrabState {
  tick: number;
  slots: number[];
  /** team per participant (0|1), null without teams */
  team: (0 | 1 | null)[];
  bodies: Body[];
  grab: GrabState;
  outAt: number[];
  crabs: Crab[];
  nextWave: number;
  wave: number;
  events: CrabEvent[];
  finished: boolean;
}

export const laneZ = (l: number) => (l - (CS2.lanes - 1) / 2) * CS2.laneW;
export const laneOf = (z: number) => Math.max(0, Math.min(CS2.lanes - 1, Math.floor((z + CS2_HALF_Z) / CS2.laneW)));

export function createCrab(slots: number[], teams: [number[], number[]] | null = null): CrabState {
  const spacing = Math.min(1.6, 12 / Math.max(1, slots.length - 1));
  return {
    tick: 0,
    slots: slots.slice(),
    team: slots.map((s) => (!teams || !teams[1].length ? null : teams[0].includes(s) ? 0 : 1)),
    bodies: slots.map((_, i) => makeBody((i - (slots.length - 1) / 2) * spacing, laneZ(2))),
    grab: makeGrab(slots.length),
    outAt: slots.map(() => -1),
    crabs: [],
    nextWave: CS2.firstWave,
    wave: 0,
    events: [],
    finished: false,
  };
}

const floor = (x: number, z: number) => (Math.abs(x) <= CS2.halfX + 0.4 && Math.abs(z) <= CS2_HALF_Z + 0.4 ? 0 : null);
const bounds = { minX: -CS2.halfX, maxX: CS2.halfX, minZ: -CS2_HALF_Z, maxZ: CS2_HALF_Z };

function spawnWave(s: CrabState, rng: Rng): void {
  const k = Math.min(1, s.tick / CS2.durationTicks);
  const speed = CS2.speedStart + (CS2.speedEnd - CS2.speedStart) * k;
  // 2..4 lanes, never all 5: someone can always dodge by switching lanes
  const count = Math.min(4, 2 + Math.floor(s.wave / 7) + (rng.chance(0.3) ? 1 : 0));
  const lanes = rng.shuffle([0, 1, 2, 3, 4]).slice(0, count);
  for (const lane of lanes) {
    if (s.crabs.length >= CS2.maxCrabs) break;
    const dir: 1 | -1 = rng.chance(0.5) ? 1 : -1;
    s.crabs.push({ lane, dir, x: -dir * CS2.spawnX - dir * rng.range(0, 2.5), speed: speed * rng.range(0.9, 1.1) });
  }
  s.wave++;
  s.events.push({ kind: 'wave' });
}

export function stepCrab(s: CrabState, inputs: readonly Readonly<PlayerInput>[], rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  if (s.tick >= s.nextWave) {
    spawnWave(s, rng);
    const k = Math.min(1, s.tick / CS2.durationTicks);
    s.nextWave = s.tick + Math.round(CS2.intervalStart + (CS2.intervalEnd - CS2.intervalStart) * k);
  }
  for (const c of s.crabs) c.x += c.dir * c.speed * dt;
  s.crabs = s.crabs.filter((c) => Math.abs(c.x) < CS2.spawnX + 3);
  grabUpdate(s.grab, s.bodies, inputs, dt, rivals(s.team), (i) => s.outAt[i]! < 0);
  s.bodies.forEach((b, i) => {
    if (s.outAt[i]! >= 0) {
      b.x += b.kx * dt;
      b.vy -= 30 * dt;
      b.y = Math.max(-2, b.y + b.vy * dt);
      return;
    }
    const m = grabMove(s.grab, i, inputs[i]!);
    stepBody(b, m.x, m.z, m.jump, dt, { floor, bounds, speed: PHYS.speed * m.speedK });
    for (const c of s.crabs) {
      if (Math.abs(b.x - c.x) > CS2.crabHalfX + b.r * 0.6) continue;
      if (Math.abs(b.z - laneZ(c.lane)) > CS2.crabHalfZ + b.r * 0.6) continue;
      if (b.y > CS2.crabTop) continue;
      s.outAt[i] = s.tick;
      b.kx = c.dir * 7;
      b.vy = 9;
      b.stun = 99;
      s.events.push({ kind: 'out', slot: s.slots[i]! });
      break;
    }
  });
  separateBodies(s.bodies.filter((_, i) => s.outAt[i]! < 0));
  grabPin(s.grab, s.bodies);
  if (s.tick >= CS2.durationTicks || crabDecided(s)) s.finished = true;
}

/** One player left (or nobody), or a whole team is out. */
export function crabDecided(s: CrabState): boolean {
  const alive = s.outAt.map((t, i) => (t < 0 ? i : -1)).filter((i) => i >= 0);
  if (alive.length <= 1) return s.slots.length > 1 || alive.length === 0;
  if (s.team.every((t) => t === null)) return false;
  const teamOut = (t: 0 | 1) => s.team.some((x) => x === t) && alive.every((i) => s.team[i] !== t);
  return teamOut(0) || teamOut(1);
}

/** Ticks until a crab reaches x in lane l (Infinity if none coming). */
export function crabEta(s: CrabState, lane: number, x: number): number {
  let best = Infinity;
  for (const c of s.crabs) {
    if (c.lane !== lane) continue;
    const ahead = (x - c.x) * c.dir; // >0: crab still has to travel
    if (ahead < -(CS2.crabHalfX + 0.4)) continue;
    best = Math.min(best, Math.max(0, ahead - CS2.crabHalfX - 0.3) / c.speed);
  }
  return best;
}

export function crabResult(s: CrabState, teams: [number[], number[]]): MinigameResult {
  const alive = (team: number[]) => team.filter((slot) => s.outAt[s.slots.indexOf(slot)]! < 0).length;
  const time = (team: number[]) => team.reduce((a, slot) => a + (s.outAt[s.slots.indexOf(slot)]! < 0 ? s.tick : s.outAt[s.slots.indexOf(slot)]!), 0);
  const a = alive(teams[0]);
  const b = alive(teams[1]);
  if (a !== b) return teamResult(teams, a > b);
  const ta = time(teams[0]);
  const tb = time(teams[1]);
  if (ta !== tb) return teamResult(teams, ta > tb);
  return { placements: [[...teams[0], ...teams[1]]], winners: [] };
}
