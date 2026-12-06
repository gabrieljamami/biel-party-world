/**
 * Tile Drop ("Chão Desabando", FFA / teams), user redesign: 5 floors stacked in the sky, each a grid
 * of separate square tiles with gaps you have to jump. A tile you touch shakes and falls 1 second
 * later. Fall through and you land on the floor below (you can steer in the air); fall off the
 * bottom floor and you're out. The last one standing (or the last team) wins. Grab rivals (C).
 * Odd floors are shifted half a step, so a gap above is usually right over a tile below. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { ringSpawn, teamResult } from '../kit/common';
import { survivalResult } from '../kit/survival';
import { makeGrab, grabUpdate, grabMove, grabPin, rivals, type GrabState } from '../kit/grab';
import type { MinigameResult } from '../../board/types';

export const TD = {
  floors: 5,
  /** tile width; tiles sit `pitch` apart, so the gap between them is pitch − tile (must be jumped) */
  tile: 1.8,
  pitch: 3.0,
  /** vertical distance between floors (top surfaces at y = 0, −gap, −2·gap …): far enough to pick a landing */
  floorGap: 14,
  /** falls are capped at this speed (units/s), so a drop between floors lasts ~1.3 s */
  maxFall: 12,
  /** a touched tile falls this long after the first touch */
  fuseTicks: 60,
  maxTicks: 150 * 60,
  /** standing tolerance past a tile's edge (the body has a radius) */
  edge: 0.2,
};

/** state 0 solid, 1 touched (t ticks left), 2 fallen (t ticks since) */
export interface TdTile {
  state: 0 | 1 | 2;
  t: number;
}
export type TdEvent =
  | { kind: 'touch'; floor: number; tile: number }
  | { kind: 'drop'; floor: number; tile: number }
  | { kind: 'land'; slot: number; floor: number }
  | { kind: 'out'; slot: number };

export interface TileDropState {
  tick: number;
  slots: number[];
  team: (0 | 1 | null)[];
  /** tiles per side: 6 up to 4 players, 7 with more */
  n: number;
  /** floors[k][tile], floor 0 on top */
  floors: TdTile[][];
  bodies: Body[];
  grab: GrabState;
  outAt: number[];
  /** floor each player last stood on */
  onFloor: number[];
  events: TdEvent[];
  finished: boolean;
}

export const floorY = (k: number): number => -k * TD.floorGap;
/** Odd floors are offset by half a pitch. */
const shift = (k: number): number => (k % 2 === 1 ? TD.pitch / 2 : 0);
export const tdHalf = (s: Pick<TileDropState, 'n'>): number => (s.n * TD.pitch) / 2;

export function tileCenter(s: Pick<TileDropState, 'n'>, k: number, i: number): { x: number; z: number } {
  const o = shift(k) - ((s.n - 1) / 2) * TD.pitch;
  return { x: (i % s.n) * TD.pitch + o, z: Math.floor(i / s.n) * TD.pitch + o };
}

/** Tile of floor k under (x, z), or -1 (gaps and outside count as -1). */
export function tileAt(s: Pick<TileDropState, 'n'>, k: number, x: number, z: number): number {
  const o = shift(k) - ((s.n - 1) / 2) * TD.pitch;
  const c = Math.round((x - o) / TD.pitch);
  const r = Math.round((z - o) / TD.pitch);
  if (c < 0 || r < 0 || c >= s.n || r >= s.n) return -1;
  const half = TD.tile / 2 + TD.edge;
  if (Math.abs(x - (c * TD.pitch + o)) > half || Math.abs(z - (r * TD.pitch + o)) > half) return -1;
  return r * s.n + c;
}

/** something to stand on at (x, z) on floor k (solid or still shaking) */
export function solidAt(s: TileDropState, k: number, x: number, z: number): boolean {
  if (k < 0 || k >= TD.floors) return false;
  const i = tileAt(s, k, x, z);
  return i >= 0 && s.floors[k]![i]!.state !== 2;
}

/** Floor a body at height y is on or falling towards (0 = top). */
export function floorOfY(y: number): number {
  return Math.max(0, Math.min(TD.floors, Math.ceil((-y - 0.5) / TD.floorGap)));
}

/** Highest standing surface under (x, z) at or below height `y`, or null. */
function groundUnder(s: TileDropState, x: number, z: number, y: number): number | null {
  for (let k = 0; k < TD.floors; k++) {
    const top = floorY(k);
    if (top > y + 0.05) continue;
    if (solidAt(s, k, x, z)) return top;
  }
  return null;
}

/** Below this the player is out (under the bottom floor). */
export const outY = (): number => floorY(TD.floors - 1) - 3;

export function createTileDrop(slots: number[], teams: [number[], number[]] | null = null): TileDropState {
  const n = slots.length > 4 ? 7 : 6;
  const s: TileDropState = {
    tick: 0,
    slots: slots.slice(),
    team: slots.map((sl) => (!teams || !teams[1].length ? null : teams[0].includes(sl) ? 0 : 1)),
    n,
    floors: Array.from({ length: TD.floors }, () => Array.from({ length: n * n }, () => ({ state: 0 as const, t: 0 }))),
    bodies: [],
    grab: makeGrab(slots.length),
    outAt: slots.map(() => -1),
    onFloor: slots.map(() => 0),
    events: [],
    finished: false,
  };
  // spawn on distinct top-floor tiles around a ring
  const used = new Set<number>();
  s.bodies = slots.map((_, i) => {
    const p = ringSpawn(slots.length, tdHalf(s) * 0.6, i);
    let best = 0;
    let bestD = Infinity;
    for (let t = 0; t < n * n; t++) {
      if (used.has(t)) continue;
      const c = tileCenter(s, 0, t);
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    used.add(best);
    const c = tileCenter(s, 0, best);
    return makeBody(c.x, c.z, 0);
  });
  return s;
}

function decided(s: TileDropState): boolean {
  const alive = s.outAt.map((t, i) => (t < 0 ? i : -1)).filter((i) => i >= 0);
  if (alive.length === 0) return true;
  if (alive.length === 1) return s.slots.length > 1;
  if (s.team[0] === null) return false;
  return alive.every((i) => s.team[i] === s.team[alive[0]!]);
}

export function stepTileDrop(s: TileDropState, inputs: readonly Readonly<PlayerInput>[], _rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  // fuses
  s.floors.forEach((tiles, k) =>
    tiles.forEach((t, i) => {
      if (t.state === 1 && --t.t <= 0) {
        t.state = 2;
        t.t = 0;
        s.events.push({ kind: 'drop', floor: k, tile: i });
      } else if (t.state === 2) t.t++;
    }),
  );
  // players
  const active = (i: number) => s.outAt[i]! < 0;
  grabUpdate(s.grab, s.bodies, inputs, dt, rivals(s.team), active);
  s.bodies.forEach((b, i) => {
    if (!active(i)) {
      // keep falling out of sight
      b.vy -= 30 * dt;
      b.y = Math.max(-80, b.y + b.vy * dt);
      return;
    }
    const m = grabMove(s.grab, i, inputs[i]!);
    const y0 = b.y;
    b.vy = Math.max(b.vy, -TD.maxFall);
    stepBody(b, m.x, m.z, m.jump, dt, { floor: (x, z) => groundUnder(s, x, z, y0), speed: PHYS.speed * m.speedK });
    // the kit's kill height is for single-floor arenas; here only the bottom of the tower counts
    b.alive = true;
    if (b.grounded) {
      const k = floorOfY(b.y);
      const t = tileAt(s, k, b.x, b.z);
      if (t >= 0 && s.floors[k]![t]!.state === 0) {
        s.floors[k]![t] = { state: 1, t: TD.fuseTicks };
        s.events.push({ kind: 'touch', floor: k, tile: t });
      }
      if (k !== s.onFloor[i]) {
        s.onFloor[i] = k;
        s.events.push({ kind: 'land', slot: s.slots[i]!, floor: k });
      }
    }
    if (b.y < outY()) {
      s.outAt[i] = s.tick;
      b.stun = 99;
      s.events.push({ kind: 'out', slot: s.slots[i]! });
    }
  });
  separateBodies(s.bodies.filter((_, i) => active(i)));
  grabPin(s.grab, s.bodies);
  if (decided(s) || s.tick >= TD.maxTicks) s.finished = true;
}

export function tileDropResult(s: TileDropState, teams: [number[], number[]] | null = null): MinigameResult {
  if (!teams || !teams[1].length || s.team[0] === null) return survivalResult(s.slots, s.outAt);
  const share = (t: number[]) => t.filter((slot) => s.outAt[s.slots.indexOf(slot)]! < 0).length / Math.max(1, t.length);
  const last = (t: number[]) => Math.max(...t.map((slot) => (s.outAt[s.slots.indexOf(slot)]! < 0 ? s.tick + 1 : s.outAt[s.slots.indexOf(slot)]!)));
  const a = share(teams[0]);
  const b = share(teams[1]);
  if (a !== b) return teamResult(teams, a > b);
  const la = last(teams[0]);
  const lb = last(teams[1]);
  if (la !== lb) return teamResult(teams, la > lb);
  return { placements: [[...teams[0], ...teams[1]]], winners: [] };
}
