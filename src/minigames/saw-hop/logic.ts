/** Saw Hop (PRD §5.2 #3): saw arms sweep a round platform at rising speed; jump over them. Pure. */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, type GrabState } from '../kit/grab';
import { ringSpawn } from '../kit/common';
import { angDiff, survivalResult } from '../kit/survival';
import type { MinigameResult } from '../../board/types';

export const SAW = {
  armLen: 7.4,
  hub: 0.9, // central pillar radius (blocked)
  bladeTop: 0.7, // feet below this when the arm passes = hit
  omega0: 1.5,
  omegaGain: 0.055, // rad/s per second
  omegaMax: 4.2,
  secondArmAt: 18 * 60,
  maxTicks: 60 * 60,
  width: 0.55, // half thickness of the sweep, world units
  /** the arm waits still in a gap between players for holdTicks, then reaches omega0 over spinUpTicks */
  holdTicks: 60,
  spinUpTicks: 120,
};

export type SawEvent = { kind: 'out'; slot: number } | { kind: 'arm' };

export interface SawState {
  tick: number;
  slots: number[];
  bodies: Body[];
  grab: GrabState;
  outAt: number[];
  angle: number;
  omega: number;
  dir: 1 | -1;
  arms: number; // 1 or 2 (opposite)
  events: SawEvent[];
  finished: boolean;
}

/**
 * Arm start angle: the middle of the widest angular gap between players, so the arm never starts on
 * top of someone (a random angle used to kill whoever stood there on the first tick).
 */
export function startAngle(bodies: readonly Pick<Body, 'x' | 'z'>[]): number {
  if (bodies.length === 0) return 0;
  const angles = bodies.map((b) => Math.atan2(b.z, b.x)).sort((a, b) => a - b);
  let best = 0;
  let bestGap = -1;
  angles.forEach((a, k) => {
    const next = k + 1 < angles.length ? angles[k + 1]! : angles[0]! + Math.PI * 2;
    if (next - a > bestGap) {
      bestGap = next - a;
      best = a + bestGap / 2;
    }
  });
  return best;
}

export function createSaw(slots: number[], rng: Rng): SawState {
  const bodies = slots.map((_, i) => {
    // a wider ring for 5+ players, so the blade (and its hit width) fits between neighbours
    const p = ringSpawn(slots.length, slots.length > 4 ? 4.4 : 3.2, i);
    return makeBody(p.x, p.z);
  });
  rng.range(0, Math.PI * 2); // (was the start angle; keeps the stream in step)
  const dir: 1 | -1 = rng.chance(0.5) ? 1 : -1;
  return {
    tick: 0,
    slots: slots.slice(),
    bodies,
    grab: makeGrab(slots.length),
    outAt: slots.map(() => -1),
    angle: startAngle(bodies),
    omega: 0,
    dir,
    arms: 1,
    events: [],
    finished: false,
  };
}

/** 6×6 tiles (2 units) without the 4 corner tiles. */
export function onPlatform(x: number, z: number): boolean {
  const c = Math.floor((x + 6) / 2);
  const r = Math.floor((z + 6) / 2);
  if (c < 0 || r < 0 || c > 5 || r > 5) return false;
  return !((c === 0 || c === 5) && (r === 0 || r === 5));
}
const floor = (x: number, z: number) => (onPlatform(x, z) ? 0 : null);

/** Arm angles currently active. */
export function armAngles(s: SawState): number[] {
  return s.arms === 2 ? [s.angle, s.angle + Math.PI] : [s.angle];
}

/** Seconds until the nearest arm reaches the angle `a` (in the sweep direction). */
export function timeToArm(s: SawState, a: number): number {
  let best = Infinity;
  for (const arm of armAngles(s)) {
    let d = angDiff(a, arm) * s.dir; // positive = ahead of the arm
    if (d < 0) d += Math.PI * 2;
    best = Math.min(best, d / Math.max(s.omega, 0.05));
  }
  return best;
}

export function stepSaw(s: SawState, inputs: readonly Readonly<PlayerInput>[], _rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const spin = s.tick - SAW.holdTicks;
  s.omega = spin <= 0 ? 0 : spin <= SAW.spinUpTicks ? SAW.omega0 * (spin / SAW.spinUpTicks) : Math.min(SAW.omegaMax, s.omega + SAW.omegaGain * dt);
  const prev = s.angle;
  s.angle += s.omega * s.dir * dt;
  if (s.tick === SAW.secondArmAt) {
    s.arms = 2;
    s.events.push({ kind: 'arm' });
  }
  grabUpdate(s.grab, s.bodies, inputs, dt, () => true, (i) => s.outAt[i]! < 0);
  s.bodies.forEach((b, i) => {
    if (s.outAt[i]! >= 0) {
      // knocked away: fly off
      b.x += b.kx * dt;
      b.z += b.kz * dt;
      b.vy -= 30 * dt;
      b.y += b.vy * dt;
      return;
    }
    const m = grabMove(s.grab, i, inputs[i]!);
    stepBody(b, m.x, m.z, m.jump, dt, { floor, speed: PHYS.speed * m.speedK });
    // central pillar
    const r = Math.hypot(b.x, b.z);
    if (r < SAW.hub + b.r && r > 1e-6) {
      b.x *= (SAW.hub + b.r) / r;
      b.z *= (SAW.hub + b.r) / r;
    }
    if (!b.alive) {
      s.outAt[i] = s.tick;
      s.events.push({ kind: 'out', slot: s.slots[i]! });
      return;
    }
    // sweep test: did an arm pass over the player this step?
    const pr = Math.hypot(b.x, b.z);
    if (pr > SAW.armLen + b.r || b.y >= SAW.bladeTop) return;
    const pa = Math.atan2(b.z, b.x);
    const half = (SAW.width + b.r) / Math.max(pr, 0.5);
    for (const off of s.arms === 2 ? [0, Math.PI] : [0]) {
      const before = angDiff(pa, prev + off) * s.dir;
      const after = angDiff(pa, s.angle + off) * s.dir;
      const crossed = (before > 0 && after <= 0 && before < 1) || Math.abs(after) < half;
      if (crossed) {
        s.outAt[i] = s.tick;
        // fling along the sweep tangent and outwards
        const tx = -Math.sin(s.angle + off) * s.dir;
        const tz = Math.cos(s.angle + off) * s.dir;
        b.kx = tx * 9 + (b.x / pr) * 4;
        b.kz = tz * 9 + (b.z / pr) * 4;
        b.vy = 8;
        b.stun = 99;
        s.events.push({ kind: 'out', slot: s.slots[i]! });
        break;
      }
    }
  });
  separateBodies(s.bodies.filter((_, i) => s.outAt[i]! < 0));
  grabPin(s.grab, s.bodies);
  const alive = s.outAt.filter((t) => t < 0).length;
  if ((s.slots.length > 1 && alive <= 1) || alive === 0 || s.tick >= SAW.maxTicks) s.finished = true;
}

export function sawResult(s: SawState): MinigameResult {
  return survivalResult(s.slots, s.outAt);
}
