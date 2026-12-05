/** Spike Floor Frenzy (PRD §5.2 #2): tiles telegraph, then spikes fire. Survive the longest. Pure. */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, type GrabState } from '../kit/grab';
import { placementsByScore, ringSpawn } from '../kit/common';
import type { MinigameResult } from '../../board/types';

export const SF = {
  n: 6,
  tile: 2,
  maxTicks: 50 * 60,
  firstWave: 90,
  intervalStart: 175,
  intervalEnd: 70,
  telegraphStart: 105,
  telegraphEnd: 42,
  activeTicks: 32,
  spikeTop: 0.55, // feet below this on an active tile = hit
};

export type TilePhase = 0 | 1 | 2; // idle, telegraph, active
export interface SpikeTile {
  phase: TilePhase;
  t: number; // ticks left in the phase
}

export type SfEvent = { kind: 'fire'; count: number } | { kind: 'out'; slot: number };

export interface SpikeState {
  tick: number;
  slots: number[];
  bodies: Body[];
  grab: GrabState;
  outAt: number[]; // tick of elimination, -1 alive
  tiles: SpikeTile[]; // n*n, index = row*n + col
  nextWave: number;
  wave: number;
  events: SfEvent[];
  finished: boolean;
}

export const half = (SF.n * SF.tile) / 2;
export const tileCenter = (i: number) => ({ x: ((i % SF.n) - (SF.n - 1) / 2) * SF.tile, z: (Math.floor(i / SF.n) - (SF.n - 1) / 2) * SF.tile });
export function tileAt(x: number, z: number): number {
  const c = Math.floor((x + half) / SF.tile);
  const r = Math.floor((z + half) / SF.tile);
  if (c < 0 || r < 0 || c >= SF.n || r >= SF.n) return -1;
  return r * SF.n + c;
}

export function createSpike(slots: number[]): SpikeState {
  return {
    tick: 0,
    slots: slots.slice(),
    bodies: slots.map((_, i) => {
      const p = ringSpawn(slots.length, slots.length > 4 ? 3.6 : 2.6, i);
      return makeBody(p.x, p.z);
    }),
    grab: makeGrab(slots.length),
    outAt: slots.map(() => -1),
    tiles: Array.from({ length: SF.n * SF.n }, () => ({ phase: 0 as TilePhase, t: 0 })),
    nextWave: SF.firstWave,
    wave: 0,
    events: [],
    finished: false,
  };
}

/** Pattern generator: rows, columns, rings, checker or random. Never covers every tile. */
export function pattern(rng: Rng, wave: number): number[] {
  const n = SF.n;
  const all = Array.from({ length: n * n }, (_, i) => i);
  const kind = rng.pick(['rows', 'cols', 'ring', 'checker', 'random', 'random'] as const);
  let out: number[];
  if (kind === 'rows' || kind === 'cols') {
    const offset = rng.int(0, 1);
    const step = wave > 6 ? 2 : 3;
    out = all.filter((i) => ((kind === 'rows' ? Math.floor(i / n) : i % n) + offset) % step !== 0 ? false : true);
    if (wave > 10) out = all.filter((i) => !out.includes(i) && rng.chance(0.25)).concat(out);
  } else if (kind === 'ring') {
    const outer = rng.chance(0.5);
    out = all.filter((i) => {
      const r = Math.floor(i / n);
      const c = i % n;
      const edge = r === 0 || c === 0 || r === n - 1 || c === n - 1;
      return outer ? edge : !edge;
    });
  } else if (kind === 'checker') {
    const parity = rng.int(0, 1);
    out = all.filter((i) => (Math.floor(i / n) + (i % n)) % 2 === parity);
  } else {
    const p = Math.min(0.6, 0.22 + wave * 0.025);
    out = all.filter(() => rng.chance(p));
  }
  if (out.length >= all.length) out = out.slice(0, all.length - 4);
  if (out.length === 0) out = [rng.int(0, all.length - 1)];
  return out;
}

const floor = (x: number, z: number) => (Math.abs(x) <= half && Math.abs(z) <= half ? 0 : null);
const bounds = { minX: -half, maxX: half, minZ: -half, maxZ: half };

export function aliveCount(s: SpikeState): number {
  return s.outAt.filter((t) => t < 0).length;
}

export function stepSpike(s: SpikeState, inputs: readonly Readonly<PlayerInput>[], rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  // tiles
  for (const t of s.tiles) {
    if (t.phase === 0) continue;
    if (--t.t <= 0) {
      if (t.phase === 1) {
        t.phase = 2;
        t.t = SF.activeTicks;
      } else t.phase = 0;
    }
  }
  if (s.tick >= s.nextWave) {
    s.wave++;
    const k = Math.min(1, s.tick / (40 * 60));
    const telegraph = Math.round(SF.telegraphStart + (SF.telegraphEnd - SF.telegraphStart) * k);
    const interval = Math.round(SF.intervalStart + (SF.intervalEnd - SF.intervalStart) * k);
    const picks = pattern(rng, s.wave).filter((i) => s.tiles[i]!.phase === 0);
    for (const i of picks) s.tiles[i] = { phase: 1, t: telegraph };
    s.events.push({ kind: 'fire', count: picks.length });
    s.nextWave = s.tick + interval;
  }
  // players
  const active = (i: number) => s.outAt[i]! < 0;
  grabUpdate(s.grab, s.bodies, inputs, dt, () => true, active);
  s.bodies.forEach((b, i) => {
    if (s.outAt[i]! >= 0) return;
    const m = grabMove(s.grab, i, inputs[i]!);
    stepBody(b, m.x, m.z, m.jump, dt, { floor, bounds, speed: PHYS.speed * m.speedK });
    const ti = tileAt(b.x, b.z);
    const tile = ti >= 0 ? s.tiles[ti] : undefined;
    if (tile && tile.phase === 2 && b.y < SF.spikeTop) {
      s.outAt[i] = s.tick;
      b.stun = 99;
      b.vy = 9;
      s.events.push({ kind: 'out', slot: s.slots[i]! });
    }
  });
  separateBodies(s.bodies.filter((_, i) => s.outAt[i]! < 0));
  grabPin(s.grab, s.bodies);
  const alive = aliveCount(s);
  if ((s.slots.length > 1 && alive <= 1) || alive === 0 || s.tick >= SF.maxTicks) s.finished = true;
}

export function spikeResult(s: SpikeState): MinigameResult {
  return placementsByScore(s.slots, (slot) => {
    const t = s.outAt[s.slots.indexOf(slot)]!;
    return t < 0 ? Number.MAX_SAFE_INTEGER : t;
  });
}
