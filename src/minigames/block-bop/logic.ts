/** Block Bop (PRD §5.2 #4): jump under blocks. "?" = 1, "!" = 3, crates are decoys (stun). Pure. */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, type GrabState } from '../kit/grab';
import { placementsByScore, ringSpawn } from '../kit/common';
import type { MinigameResult } from '../../board/types';

export const BB = {
  cols: 5,
  rows: 3,
  spacing: 2.6,
  blockY: 3.0, // block bottom
  half: 0.65, // block half size
  halfX: 6.6,
  halfZ: 4.6,
  durationTicks: 30 * 60,
  active: 6,
  respawnTicks: 45,
  crateStun: 0.6,
};

export type BlockKind = 'q' | 'ex' | 'crate';
export interface Block {
  kind: BlockKind;
  active: boolean;
  cooldown: number;
  bump: number; // ticks of bump animation left
}
export type BbEvent = { kind: 'bop'; slot: number; cell: number; value: number; crate: boolean };

export interface BlockBopState {
  tick: number;
  slots: number[];
  bodies: Body[];
  grab: GrabState;
  scores: number[];
  blocks: Block[];
  /** blocks kept active (more with 5+ players) */
  active: number;
  events: BbEvent[];
  finished: boolean;
}

export const cellPos = (i: number) => ({ x: ((i % BB.cols) - (BB.cols - 1) / 2) * BB.spacing, z: (Math.floor(i / BB.cols) - (BB.rows - 1) / 2) * BB.spacing });

function rollKind(rng: Rng): BlockKind {
  return rng.weighted<BlockKind>([
    ['q', 62],
    ['ex', 16],
    ['crate', 22],
  ]);
}

export function createBlockBop(slots: number[], rng: Rng): BlockBopState {
  const n = BB.cols * BB.rows;
  const blocks: Block[] = Array.from({ length: n }, () => ({ kind: 'q' as BlockKind, active: false, cooldown: 0, bump: 0 }));
  const active = slots.length > 4 ? BB.active + 3 : BB.active;
  for (const i of rng.shuffle(Array.from({ length: n }, (_, k) => k)).slice(0, active)) {
    blocks[i] = { kind: rollKind(rng), active: true, cooldown: 0, bump: 0 };
  }
  return {
    tick: 0,
    slots: slots.slice(),
    bodies: slots.map((_, i) => {
      const p = ringSpawn(slots.length, 3.5, i);
      return makeBody(p.x, p.z * 0.8);
    }),
    grab: makeGrab(slots.length),
    scores: slots.map(() => 0),
    blocks,
    active,
    events: [],
    finished: false,
  };
}

const floor = (x: number, z: number) => (Math.abs(x) <= BB.halfX + 0.4 && Math.abs(z) <= BB.halfZ + 0.4 ? 0 : null);
const bounds = { minX: -BB.halfX, maxX: BB.halfX, minZ: -BB.halfZ, maxZ: BB.halfZ };
export const VALUE: Record<BlockKind, number> = { q: 1, ex: 3, crate: 0 };

export function stepBlockBop(s: BlockBopState, inputs: readonly Readonly<PlayerInput>[], rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  for (const b of s.blocks) if (b.bump > 0) b.bump--;
  grabUpdate(s.grab, s.bodies, inputs, dt, () => true, () => true);
  s.bodies.forEach((b, i) => {
    const m = grabMove(s.grab, i, inputs[i]!);
    const prevHead = b.y + b.h;
    stepBody(b, m.x, m.z, m.jump, dt, { floor, bounds, speed: PHYS.speed * m.speedK });
    if (b.vy <= 0) return;
    const head = b.y + b.h;
    if (head < BB.blockY || prevHead > BB.blockY + 0.25) return;
    for (let c = 0; c < s.blocks.length; c++) {
      const blk = s.blocks[c]!;
      if (!blk.active) continue;
      const p = cellPos(c);
      if (Math.abs(b.x - p.x) > BB.half + b.r * 0.5 || Math.abs(b.z - p.z) > BB.half + b.r * 0.5) continue;
      // bonk
      b.vy = 0;
      b.y = BB.blockY - b.h;
      blk.active = false;
      blk.bump = 14;
      blk.cooldown = BB.respawnTicks;
      const value = VALUE[blk.kind];
      if (blk.kind === 'crate') b.stun = BB.crateStun;
      else s.scores[i]! += value;
      s.events.push({ kind: 'bop', slot: s.slots[i]!, cell: c, value, crate: blk.kind === 'crate' });
      break;
    }
  });
  separateBodies(s.bodies);
  grabPin(s.grab, s.bodies);
  // respawn: keep s.active blocks around, in a different cell
  const activeCount = s.blocks.filter((b) => b.active).length;
  for (const blk of s.blocks) if (!blk.active && blk.cooldown > 0) blk.cooldown--;
  if (activeCount < s.active) {
    const free = s.blocks.map((b, i) => (!b.active && b.cooldown === 0 ? i : -1)).filter((i) => i >= 0);
    if (free.length && s.tick % 20 === 0) {
      const i = rng.pick(free);
      s.blocks[i] = { kind: rollKind(rng), active: true, cooldown: 0, bump: 0 };
    }
  }
  if (s.tick >= BB.durationTicks) s.finished = true;
}

export function blockBopResult(s: BlockBopState): MinigameResult {
  return placementsByScore(s.slots, (slot) => s.scores[s.slots.indexOf(slot)]!);
}
