/**
 * Fruit Match ("Memória de Frutas", FFA, replaces the old number-sequence game). A big grid of square
 * tiles, each showing a fruit. Memorise them; then the tiles flip face down and one fruit is shown on
 * the screens: run to a tile that had that fruit before time runs out. Every other tile drops away and
 * whoever stands on one falls into the slime below. 3 rounds, each with less time to memorise and
 * fewer safe tiles. The last ones standing win. Grab rivals (C). Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, type GrabState } from '../kit/grab';
import { ringSpawn } from '../kit/common';
import { survivalResult } from '../kit/survival';
import type { MinigameResult } from '../../board/types';

/** fruit kinds (the view draws them in this order) */
export const FRUITS = ['maçã', 'banana', 'uva', 'laranja', 'morango', 'melancia', 'pera', 'cereja'] as const;

export const FM = {
  /** tile width and centre spacing (the thin gaps are walkable while every tile is up) */
  tile: 2.4,
  pitch: 2.6,
  rounds: 3,
  /** memorise time per round (ticks): about ten seconds, then less */
  showTicks: [600, 420, 300],
  /** flip face down */
  hideTicks: 36,
  /** run to a matching tile */
  pickTicks: [330, 300, 270],
  /** flip face up again, then the wrong tiles drop */
  revealTicks: 54,
  dropTicks: 120,
  /** the floor comes back for the next round */
  restoreTicks: 60,
  /** safe tiles per round: 4 players or fewer / more */
  safe: [
    [4, 3, 2],
    [6, 5, 3],
  ],
  /** standing tolerance past a safe tile's edge (the body has a radius) */
  edge: 0.15,
  /** below this you're in the slime: out */
  outY: -4,
};

export type FmPhase = 'show' | 'hide' | 'pick' | 'reveal' | 'drop' | 'restore';
export type FmEvent = { kind: 'phase'; phase: FmPhase } | { kind: 'out'; slot: number };

export interface FruitState {
  tick: number;
  slots: number[];
  /** tiles per side: 5 up to 4 players, 6 with more */
  n: number;
  /** fruit kind on each tile (index = row * n + col) */
  layout: number[];
  /** the fruit to find this round */
  target: number;
  round: number;
  phase: FmPhase;
  /** ticks left in the phase */
  timer: number;
  bodies: Body[];
  grab: GrabState;
  outAt: number[];
  events: FmEvent[];
  finished: boolean;
}

export const fmHalf = (s: Pick<FruitState, 'n'>): number => (s.n * FM.pitch) / 2;
export const kindsFor = (n: number): number => (n >= 6 ? 7 : 6);

export function tileCenter(s: Pick<FruitState, 'n'>, i: number): { x: number; z: number } {
  const o = ((s.n - 1) / 2) * FM.pitch;
  return { x: (i % s.n) * FM.pitch - o, z: Math.floor(i / s.n) * FM.pitch - o };
}

/** Tile nearest (x, z) on the grid (gaps belong to the nearest tile), or -1 outside. */
export function tileAt(s: Pick<FruitState, 'n'>, x: number, z: number): number {
  const o = ((s.n - 1) / 2) * FM.pitch;
  const c = Math.round((x + o) / FM.pitch);
  const r = Math.round((z + o) / FM.pitch);
  if (c < 0 || r < 0 || c >= s.n || r >= s.n) return -1;
  return r * s.n + c;
}

/** Is (x, z) on the tile itself (not a gap next to it)? */
export function onTile(s: Pick<FruitState, 'n'>, i: number, x: number, z: number): boolean {
  const c = tileCenter(s, i);
  const h = FM.tile / 2 + FM.edge;
  return Math.abs(x - c.x) <= h && Math.abs(z - c.z) <= h;
}

/** Tiles still standing during the drop: the ones with the target fruit. */
export const isSafe = (s: FruitState, i: number): boolean => s.layout[i] === s.target;

/** The wrong tiles are gone (or still coming back up). */
export const floorDown = (s: FruitState): boolean => s.phase === 'drop' || s.phase === 'restore';

function safeCount(s: FruitState, round: number): number {
  return FM.safe[s.slots.length > 4 ? 1 : 0]![Math.min(round, FM.rounds - 1)]!;
}

/** New fruit layout for the round: `safe` tiles of the target, the rest shared out between the other kinds. */
export function makeLayout(s: FruitState, rng: Rng): void {
  const kinds = kindsFor(s.n);
  const total = s.n * s.n;
  s.target = rng.int(0, kinds - 1);
  const safe = safeCount(s, s.round);
  const others = Array.from({ length: kinds }, (_, k) => k).filter((k) => k !== s.target);
  const list: number[] = Array.from({ length: safe }, () => s.target);
  for (let k = 0; list.length < total; k++) list.push(others[k % others.length]!);
  // shuffle until the safe tiles aren't all bunched together (spread is part of the fun)
  let best = rng.shuffle(list);
  for (let tries = 0; tries < 8 && clumped(s, best); tries++) best = rng.shuffle(list);
  s.layout = best;
}

/** true if every target tile touches another target tile (one easy blob) */
function clumped(s: FruitState, layout: number[]): boolean {
  const safe = layout.map((f, i) => (f === s.target ? i : -1)).filter((i) => i >= 0);
  if (safe.length < 2) return false;
  return safe.every((i) => safe.some((j) => j !== i && Math.abs((i % s.n) - (j % s.n)) + Math.abs(Math.floor(i / s.n) - Math.floor(j / s.n)) === 1));
}

export function createFruit(slots: number[], rng: Rng): FruitState {
  const n = slots.length > 4 ? 6 : 5;
  const s: FruitState = {
    tick: 0,
    slots: slots.slice(),
    n,
    layout: [],
    target: 0,
    round: 0,
    phase: 'show',
    timer: FM.showTicks[0]!,
    bodies: slots.map((_, i) => {
      const p = ringSpawn(slots.length, n * FM.pitch * 0.25, i);
      return makeBody(p.x, p.z);
    }),
    grab: makeGrab(slots.length),
    outAt: slots.map(() => -1),
    events: [],
    finished: false,
  };
  makeLayout(s, rng);
  return s;
}

/** Ground under (x, z): the whole grid, or only the safe tiles while the others are down. */
function groundAt(s: FruitState, x: number, z: number): number | null {
  const h = fmHalf(s);
  if (Math.abs(x) > h || Math.abs(z) > h) return null;
  if (!floorDown(s)) return 0;
  const i = tileAt(s, x, z);
  return i >= 0 && isSafe(s, i) && onTile(s, i, x, z) ? 0 : null;
}

const alive = (s: FruitState): number => s.outAt.filter((t) => t < 0).length;

function enter(s: FruitState, phase: FmPhase, ticks: number): void {
  s.phase = phase;
  s.timer = ticks;
  s.events.push({ kind: 'phase', phase });
}

export function stepFruit(s: FruitState, inputs: readonly Readonly<PlayerInput>[], rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const active = (i: number) => s.outAt[i]! < 0;
  grabUpdate(s.grab, s.bodies, inputs, dt, () => true, active);
  s.bodies.forEach((b, i) => {
    if (!active(i)) {
      // keep sinking out of sight
      b.vy -= 30 * dt;
      b.y = Math.max(-30, b.y + b.vy * dt);
      return;
    }
    const m = grabMove(s.grab, i, inputs[i]!);
    stepBody(b, m.x, m.z, m.jump, dt, { floor: (x, z) => groundAt(s, x, z), speed: PHYS.speed * m.speedK });
    b.alive = true;
    if (b.y < FM.outY) {
      s.outAt[i] = s.tick;
      b.stun = 99;
      s.events.push({ kind: 'out', slot: s.slots[i]! });
    }
  });
  separateBodies(s.bodies.filter((_, i) => active(i)));
  grabPin(s.grab, s.bodies);
  if (--s.timer > 0) return;
  const r = s.round;
  switch (s.phase) {
    case 'show':
      enter(s, 'hide', FM.hideTicks);
      break;
    case 'hide':
      enter(s, 'pick', FM.pickTicks[r]!);
      break;
    case 'pick':
      enter(s, 'reveal', FM.revealTicks);
      break;
    case 'reveal':
      enter(s, 'drop', FM.dropTicks);
      break;
    case 'drop': {
      const left = alive(s);
      if (s.round + 1 >= FM.rounds || left === 0 || (s.slots.length > 1 && left <= 1)) {
        s.finished = true;
        return;
      }
      enter(s, 'restore', FM.restoreTicks);
      break;
    }
    case 'restore':
      s.round++;
      makeLayout(s, rng);
      enter(s, 'show', FM.showTicks[s.round]!);
      break;
  }
}

export function fruitResult(s: FruitState): MinigameResult {
  return survivalResult(s.slots, s.outAt);
}
