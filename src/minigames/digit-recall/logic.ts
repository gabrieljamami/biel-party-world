/**
 * Digit Recall (PRD §5.2 #5): digits flash in sequence; stand on the matching floor tiles in order.
 * 4 rounds (3–6 digits). Completing a round = 1 point, first to complete = +1. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, isHeld, type GrabState } from '../kit/grab';
import { placementsByScore } from '../kit/common';
import type { MinigameResult } from '../../board/types';

export const DR = {
  cols: 5,
  rows: 2,
  tile: 2,
  showTicks: 48,
  gapTicks: 14,
  inputBase: 5 * 60,
  inputPerDigit: 60,
  reviewTicks: 100,
  standTicks: 10,
  lengths: [3, 4, 5, 6],
};

export const DR_HALF_X = (DR.cols * DR.tile) / 2;
/** floor is 5×3 tiles: two digit rows (z −3..1) and a strip in front (z 1..3) to wait on */
export const DR_HALF_Z = 3;
export const DR_WAIT_Z = 2;
/** x of participant i's waiting spot on the front strip */
export const waitX = (i: number, n: number): number => (i - (n - 1) / 2) * Math.min(2, 9 / Math.max(1, n - 1));

export type DrPhase = 'show' | 'input' | 'review';
export interface DrPlayer {
  progress: number;
  failed: boolean;
  doneAt: number;
  lastReg: number;
  stand: number;
  score: number;
}
export type DrEvent = { kind: 'good' | 'bad' | 'done'; slot: number; tile: number } | { kind: 'flash'; tile: number } | { kind: 'phase'; phase: DrPhase };

export interface DigitState {
  tick: number;
  slots: number[];
  bodies: Body[];
  grab: GrabState;
  players: DrPlayer[];
  round: number;
  seq: number[];
  phase: DrPhase;
  timer: number; // ticks left in phase
  showIndex: number;
  firstDone: boolean;
  events: DrEvent[];
  finished: boolean;
}

/** digit d sits on tile d: 0–4 back row, 5–9 front row */
export function tileCenter(d: number): { x: number; z: number } {
  return { x: ((d % DR.cols) - (DR.cols - 1) / 2) * DR.tile, z: (Math.floor(d / DR.cols) - 1) * DR.tile };
}
export function tileAt(x: number, z: number): number {
  const c = Math.floor((x + DR_HALF_X) / DR.tile);
  const r = Math.floor((z + DR_HALF_Z) / DR.tile);
  if (c < 0 || c >= DR.cols || r < 0 || r >= DR.rows) return -1;
  return r * DR.cols + c;
}

function makeSeq(rng: Rng, len: number): number[] {
  const out: number[] = [];
  while (out.length < len) {
    const d = rng.int(0, 9);
    if (d !== out[out.length - 1]) out.push(d);
  }
  return out;
}

export function createDigit(slots: number[], rng: Rng): DigitState {
  const seq = makeSeq(rng, DR.lengths[0]!);
  return {
    tick: 0,
    slots: slots.slice(),
    bodies: slots.map((_, i) => makeBody(waitX(i, slots.length), DR_WAIT_Z)),
    grab: makeGrab(slots.length),
    players: slots.map(() => ({ progress: 0, failed: false, doneAt: -1, lastReg: -1, stand: 0, score: 0 })),
    round: 0,
    seq,
    phase: 'show',
    timer: seq.length * (DR.showTicks + DR.gapTicks) + 30,
    showIndex: -1,
    firstDone: false,
    events: [],
    finished: false,
  };
}

const floor = (x: number, z: number) => (Math.abs(x) <= DR_HALF_X + 0.4 && Math.abs(z) <= DR_HALF_Z + 0.4 ? 0 : null);
const bounds = { minX: -DR_HALF_X, maxX: DR_HALF_X, minZ: -DR_HALF_Z, maxZ: DR_HALF_Z };

export function stepDigit(s: DigitState, inputs: readonly Readonly<PlayerInput>[], rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  grabUpdate(s.grab, s.bodies, inputs, dt, () => true, () => true);
  s.bodies.forEach((b, i) => {
    const m = grabMove(s.grab, i, inputs[i]!);
    stepBody(b, m.x, m.z, m.jump, dt, { floor, bounds, speed: PHYS.speed * m.speedK });
  });
  separateBodies(s.bodies);
  grabPin(s.grab, s.bodies);
  s.timer--;
  if (s.phase === 'show') {
    // digit k shows during [k*(show+gap), k*(show+gap)+show)
    const per = DR.showTicks + DR.gapTicks;
    const elapsed = s.seq.length * per + 30 - s.timer;
    const k = Math.floor((elapsed - 30) / per);
    if (elapsed >= 30 && k < s.seq.length && (elapsed - 30) % per === 0) {
      s.showIndex = k;
      s.events.push({ kind: 'flash', tile: s.seq[k]! });
    }
    if (elapsed >= 30 && (elapsed - 30) % per === DR.showTicks) s.showIndex = -1;
    if (s.timer <= 0) {
      s.phase = 'input';
      s.timer = DR.inputBase + DR.inputPerDigit * s.seq.length;
      s.firstDone = false;
      s.players.forEach((p, i) => {
        p.progress = 0;
        p.failed = false;
        p.doneAt = -1;
        p.stand = 0;
        p.lastReg = tileAt(s.bodies[i]!.x, s.bodies[i]!.z);
      });
      s.events.push({ kind: 'phase', phase: 'input' });
    }
    return;
  }
  if (s.phase === 'input') {
    s.players.forEach((p, i) => {
      if (p.failed || p.doneAt >= 0) return;
      const b = s.bodies[i]!;
      const t = tileAt(b.x, b.z);
      // a carried player can't register tiles (no forced wrong answers)
      const still = b.grounded && Math.hypot(b.vx, b.vz) < 0.8 && !isHeld(s.grab, i);
      p.stand = still && t >= 0 && t !== p.lastReg ? p.stand + 1 : 0;
      if (t !== p.lastReg && t >= 0 && p.stand >= DR.standTicks) {
        p.lastReg = t;
        p.stand = 0;
        if (t === s.seq[p.progress]) {
          p.progress++;
          s.events.push({ kind: 'good', slot: s.slots[i]!, tile: t });
          if (p.progress >= s.seq.length) {
            p.doneAt = s.tick;
            p.score += s.firstDone ? 1 : 2;
            s.firstDone = true;
            s.events.push({ kind: 'done', slot: s.slots[i]!, tile: t });
          }
        } else {
          p.failed = true;
          s.events.push({ kind: 'bad', slot: s.slots[i]!, tile: t });
        }
      }
      // leaving a tile lets you register it again later
      if (t !== p.lastReg && !still) p.stand = 0;
    });
    const allDone = s.players.every((p) => p.failed || p.doneAt >= 0);
    if (s.timer <= 0 || allDone) {
      s.phase = 'review';
      s.timer = DR.reviewTicks;
      s.events.push({ kind: 'phase', phase: 'review' });
    }
    return;
  }
  // review
  if (s.timer <= 0) {
    s.round++;
    if (s.round >= DR.lengths.length) {
      s.finished = true;
      return;
    }
    s.seq = makeSeq(rng, DR.lengths[s.round]!);
    s.phase = 'show';
    s.timer = s.seq.length * (DR.showTicks + DR.gapTicks) + 30;
    s.showIndex = -1;
    s.events.push({ kind: 'phase', phase: 'show' });
  }
}

export function digitResult(s: DigitState): MinigameResult {
  return placementsByScore(s.slots, (slot) => {
    const p = s.players[s.slots.indexOf(slot)]!;
    return p.score * 100 + p.progress;
  });
}
