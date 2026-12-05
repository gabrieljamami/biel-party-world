/**
 * Key Keeper (PRD §5.2 #7, few vs many): each player on the smaller side holds a Key for 30 s while
 * the others try to tag them (cylinder overlap). Keepers run 35% faster (25% in the old round arena;
 * raised for the wide field, where three chasers can sweep it like a net). A tagged keeper drops their
 * Key and is out; the chasers win once every keeper is tagged.
 * Wide field (user request): a shallow river down the middle slows everyone down; two wooden bridges
 * cross it (jump up onto them), and crates, some stacked as steps, can be climbed. Every obstacle top
 * is within one jump of the ground next to it. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, bodiesOverlap, PHYS, type Body, type AABB } from '../kit/physics';
import { teamResult } from '../kit/common';
import { makeGrab, grabUpdate, grabMove, grabPin, isHeld, type GrabState } from '../kit/grab';
import type { MinigameResult } from '../../board/types';

export interface KkObstacle {
  x: number;
  z: number;
  /** half extents on the ground */
  hx: number;
  hz: number;
  /** height of the top surface */
  top: number;
  kind: 'crate' | 'bridge';
}

/** Left half of the field; the right half is the same rotated 180° about the centre. */
const LEFT: KkObstacle[] = [
  { x: -6.5, z: -1.4, hx: 0.7, hz: 0.7, top: 1.0, kind: 'crate' },
  { x: -4.6, z: 3.0, hx: 0.7, hz: 0.7, top: 1.0, kind: 'crate' },
  { x: -10.2, z: -0.6, hx: 0.7, hz: 0.7, top: 1.0, kind: 'crate' },
  // steps: a low crate next to a tall one
  { x: -10.5, z: 3.4, hx: 0.7, hz: 0.7, top: 0.9, kind: 'crate' },
  { x: -11.9, z: 3.4, hx: 0.7, hz: 0.7, top: 1.8, kind: 'crate' },
  // a low wall of two crates
  { x: -7.0, z: 5.9, hx: 1.4, hz: 0.6, top: 0.9, kind: 'crate' },
  { x: -12.6, z: -5.6, hx: 0.7, hz: 0.7, top: 1.0, kind: 'crate' },
  { x: -6.8, z: -6.6, hx: 0.7, hz: 0.7, top: 0.9, kind: 'crate' },
  { x: -8.2, z: -6.6, hx: 0.7, hz: 0.7, top: 1.8, kind: 'crate' },
];

export const KK = {
  /** field half size (x wide, z deep) */
  halfX: 15,
  halfZ: 9.5,
  /** the river: |x| < riverHalf, shallow water a little below the ground */
  riverHalf: 2,
  riverY: -0.45,
  riverSpeed: 0.55,
  /** bridges across the river (deck top height) */
  bridgeZ: [-5, 5] as const,
  bridgeHalfX: 3.4,
  bridgeHalfZ: 1.1,
  bridgeTop: 1.0,
  soloSpeed: PHYS.speed * 1.35,
  durationTicks: 20 * 60,
  graceTicks: 45,
  /** chasers who bump into each other are dazed */
  bumpStun: 0.5,
  obstacles: [] as KkObstacle[],
};
KK.obstacles = [
  ...KK.bridgeZ.map((z): KkObstacle => ({ x: 0, z, hx: KK.bridgeHalfX, hz: KK.bridgeHalfZ, top: KK.bridgeTop, kind: 'bridge' })),
  ...LEFT,
  ...LEFT.map((o) => ({ ...o, x: -o.x, z: -o.z })),
];

export const KK_BOXES: AABB[] = KK.obstacles.map((o) => ({
  minX: o.x - o.hx,
  maxX: o.x + o.hx,
  minY: o.kind === 'bridge' ? -1 : 0,
  maxY: o.top,
  minZ: o.z - o.hz,
  maxZ: o.z + o.hz,
}));

export const inRiver = (x: number): boolean => Math.abs(x) < KK.riverHalf;
/** ground height (river bed or grass); the field has walls all round, so never null */
export const kkFloor = (x: number, _z: number): number => (inRiver(x) ? KK.riverY : 0);
const bounds = () => ({ minX: -KK.halfX, maxX: KK.halfX, minZ: -KK.halfZ, maxZ: KK.halfZ });

export type KkEvent = { kind: 'tag'; by: number; keeper: number } | { kind: 'bump'; a: number; b: number };

export interface KeyState {
  tick: number;
  slots: number[];
  /** keeper slots (the smaller side) */
  keepers: number[];
  bodies: Body[];
  grab: GrabState;
  /** per participant: slot of whoever tagged this keeper, -1 if still holding the Key */
  taggedBy: number[];
  events: KkEvent[];
  finished: boolean;
}

export function createKey(slots: number[], keepers: number | number[]): KeyState {
  const keep = (Array.isArray(keepers) ? keepers : [keepers]).filter((k) => slots.includes(k));
  const chasers = slots.filter((s) => !keep.includes(s));
  return {
    tick: 0,
    slots: slots.slice(),
    keepers: keep,
    bodies: slots.map((s) => {
      const kk = keep.indexOf(s);
      if (kk >= 0) {
        // keepers start just across the river, spread out
        const zk = keep.length === 1 ? 0 : (kk - (keep.length - 1) / 2) * 3.2;
        return makeBody(KK.riverHalf + 1.2, zk);
      }
      // chasers line up along the far left edge
      const k = chasers.indexOf(s);
      const zc = (k - (chasers.length - 1) / 2) * Math.min(2.6, 12 / Math.max(1, chasers.length - 1));
      return makeBody(-(KK.halfX - 0.8), zc);
    }),
    grab: makeGrab(slots.length),
    taggedBy: slots.map(() => -1),
    events: [],
    finished: false,
  };
}

export const isKeeper = (s: KeyState, i: number): boolean => s.keepers.includes(s.slots[i]!);
/** keeper still in play (has the Key) */
export const keeperActive = (s: KeyState, i: number): boolean => isKeeper(s, i) && s.taggedBy[i]! < 0;


export function stepKey(s: KeyState, inputs: readonly Readonly<PlayerInput>[], _rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const out = (i: number) => isKeeper(s, i) && s.taggedBy[i]! >= 0;
  // chasers can grab keepers (that tags them) and keepers can grab chasers to stall them
  grabUpdate(s.grab, s.bodies, inputs, dt, (i, j) => isKeeper(s, i) !== isKeeper(s, j), (i) => !out(i));
  s.bodies.forEach((b, i) => {
    if (out(i)) {
      stepBody(b, 0, 0, false, dt, { floor: kkFloor, boxes: KK_BOXES, bounds: bounds() });
      return;
    }
    const m = grabMove(s.grab, i, inputs[i]!);
    // wading through the river is slow (on a bridge you're above it)
    const wading = inRiver(b.x) && b.y < 0.2 ? KK.riverSpeed : 1;
    const speed = (isKeeper(s, i) ? KK.soloSpeed : PHYS.speed) * m.speedK * wading;
    stepBody(b, m.x, m.z, m.jump, dt, { floor: kkFloor, boxes: KK_BOXES, bounds: bounds(), speed });
  });
  // chaser pile-ups: both get dazed and pushed apart
  for (let i = 0; i < s.bodies.length; i++) {
    if (isKeeper(s, i) || isHeld(s.grab, i)) continue;
    for (let j = i + 1; j < s.bodies.length; j++) {
      if (isKeeper(s, j) || isHeld(s.grab, j)) continue;
      const a = s.bodies[i]!;
      const b = s.bodies[j]!;
      if (a.stun > 0 || b.stun > 0 || !bodiesOverlap(a, b, 0.02)) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz) || 1;
      a.stun = b.stun = KK.bumpStun;
      a.kx = (-dx / d) * 5;
      a.kz = (-dz / d) * 5;
      b.kx = (dx / d) * 5;
      b.kz = (dz / d) * 5;
      s.events.push({ kind: 'bump', a: s.slots[i]!, b: s.slots[j]! });
    }
  }
  separateBodies(s.bodies.filter((_, i) => !out(i)));
  grabPin(s.grab, s.bodies);
  if (s.tick > KK.graceTicks) {
    for (let k = 0; k < s.bodies.length; k++) {
      if (!keeperActive(s, k)) continue;
      const keeper = s.bodies[k]!;
      for (let i = 0; i < s.bodies.length; i++) {
        if (isKeeper(s, i)) continue;
        const grabbing = s.grab.holding[i] === k;
        if (grabbing || bodiesOverlap(keeper, s.bodies[i]!, 0.05)) {
          s.taggedBy[k] = s.slots[i]!;
          s.events.push({ kind: 'tag', by: s.slots[i]!, keeper: s.slots[k]! });
          keeper.stun = 99;
          break;
        }
      }
    }
    if (s.bodies.every((_, i) => !keeperActive(s, i))) {
      s.finished = true;
      return;
    }
  }
  if (s.tick >= KK.durationTicks) s.finished = true;
}

/** Keepers win if any of them still has a Key. */
export function keepersWon(s: KeyState): boolean {
  return s.bodies.some((_, i) => keeperActive(s, i));
}

export function keyResult(s: KeyState, teams: [number[], number[]]): MinigameResult {
  const keeperSideIsA = s.keepers.some((k) => teams[0].includes(k));
  return teamResult(teams, keeperSideIsA ? keepersWon(s) : !keepersWon(s));
}
