/**
 * Cannon Crossfire (PRD §5.2 #6, few vs many): each gunner on the smaller side aims a reticle and
 * fires with A (cooldown ~0.63 s). A lone gunner alternates two cannons; with more gunners each has
 * one. The runners win if anyone survives 30 s. With more than 3 runners the field is bigger, and a
 * gunner facing more than 3 runners gets a wider blast. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, clamp, PHYS, type Body } from '../kit/physics';
import { teamResult } from '../kit/common';
import { makeGrab, grabUpdate, grabMove, grabPin, type GrabState } from '../kit/grab';
import type { MinigameResult } from '../../board/types';

export const CC = {
  halfX: 5.6,
  halfZ: 4.6,
  cannonZ: -7.4,
  cannonX: [-3.4, 3.4],
  reticleSpeed: 10,
  /** ticks between shots per gunner (38 ≈ 80% of the old rate of one shot every 30 ticks) */
  cooldown: 38,
  flight: 36,
  blastR: 2.0,
  durationTicks: 30 * 60,
};

export interface Ball {
  from: number; // cannon index
  fx: number;
  fz: number;
  tx: number;
  tz: number;
  t: number;
}
export type CcEvent = { kind: 'fire'; cannon: number; gunner: number } | { kind: 'boom'; x: number; z: number; hit: number[] };

export interface Field {
  halfX: number;
  halfZ: number;
  cannonZ: number;
  cannonX: number[];
}

/** Field size for this many runners and gunners. */
export function cannonField(runners: number, gunners: number): Field {
  const big = runners > 3;
  const halfX = big ? 7.6 : CC.halfX;
  const halfZ = big ? 5.6 : CC.halfZ;
  const n = Math.max(2, gunners);
  const span = big ? 9 : 6.8;
  const cannonX = Array.from({ length: n }, (_, k) => (n === 1 ? 0 : -span / 2 + (span * k) / (n - 1)));
  return { halfX, halfZ, cannonZ: -(halfZ + 2.8), cannonX };
}

export interface CannonState {
  tick: number;
  slots: number[];
  /** gunner slots (the smaller side) */
  gunners: number[];
  field: Field;
  bodies: Body[]; // all participants (gunner bodies are parked by the cannons)
  grab: GrabState;
  outAt: number[];
  /** per gunner (index into gunners) */
  reticles: { x: number; z: number }[];
  cooldowns: number[];
  /** lone gunner: which of the two cannons fires next */
  next: number;
  aim: number[]; // cannon yaw (radians) for the view
  balls: Ball[];
  events: CcEvent[];
  finished: boolean;
  soloWon: boolean;
}

export function createCannon(slots: number[], gunners: number | number[]): CannonState {
  const guns = (Array.isArray(gunners) ? gunners : [gunners]).filter((g) => slots.includes(g));
  const team = slots.filter((s) => !guns.includes(s));
  const field = cannonField(team.length, guns.length);
  const spacing = Math.min(3, (field.halfX * 2 - 1.5) / Math.max(1, team.length - 1));
  return {
    tick: 0,
    slots: slots.slice(),
    gunners: guns,
    field,
    bodies: slots.map((s) => {
      const g = guns.indexOf(s);
      if (g >= 0) {
        const cx = guns.length === 1 ? 0 : field.cannonX[g]!;
        const b = makeBody(cx + (guns.length === 1 ? 0 : 1.1), field.cannonZ - 0.6);
        b.facing = 0;
        return b;
      }
      const i = team.indexOf(s);
      return makeBody((i - (team.length - 1) / 2) * spacing, 2.5);
    }),
    grab: makeGrab(slots.length),
    outAt: slots.map(() => -1),
    reticles: guns.map((_, g) => ({ x: guns.length === 1 ? 0 : field.cannonX[g]! * 0.5, z: 0 })),
    cooldowns: guns.map(() => 30),
    next: 0,
    aim: field.cannonX.map(() => 0),
    balls: [],
    events: [],
    finished: false,
    soloWon: false,
  };
}

export const isGunner = (s: CannonState, i: number): boolean => s.gunners.includes(s.slots[i]!);

export function stepCannon(s: CannonState, inputs: readonly Readonly<PlayerInput>[], _rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const f = s.field;
  const floor = (x: number, z: number) => (Math.abs(x) <= f.halfX + 0.4 && Math.abs(z) <= f.halfZ + 0.4 ? 0 : null);
  const bounds = { minX: -f.halfX, maxX: f.halfX, minZ: -f.halfZ, maxZ: f.halfZ };
  // gunners
  s.gunners.forEach((slot, g) => {
    const gi = s.slots.indexOf(slot);
    const inp = inputs[gi]!;
    const r = s.reticles[g]!;
    r.x = clamp(r.x + inp.move.x * CC.reticleSpeed * dt, -f.halfX, f.halfX);
    r.z = clamp(r.z - inp.move.y * CC.reticleSpeed * dt, -f.halfZ, f.halfZ);
    const myCannons = s.gunners.length === 1 ? [0, 1] : [g];
    for (const k of myCannons) s.aim[k] = Math.atan2(r.x - f.cannonX[k]!, r.z - f.cannonZ);
    if (s.cooldowns[g]! > 0) s.cooldowns[g]!--;
    if (inp.a.pressed && s.cooldowns[g] === 0) {
      const k = s.gunners.length === 1 ? s.next : g;
      if (s.gunners.length === 1) s.next = 1 - s.next;
      s.cooldowns[g] = CC.cooldown;
      s.balls.push({ from: k, fx: f.cannonX[k]!, fz: f.cannonZ, tx: r.x, tz: r.z, t: 0 });
      s.events.push({ kind: 'fire', cannon: k, gunner: slot });
    }
    s.bodies[gi]!.facing = Math.atan2(r.x - s.bodies[gi]!.x, r.z - f.cannonZ);
  });
  // runners (they are all one team: grab has no rivals in reach, kept for a uniform control scheme)
  const runner = (i: number) => !isGunner(s, i) && s.outAt[i]! < 0;
  grabUpdate(s.grab, s.bodies, inputs, dt, () => false, runner);
  s.bodies.forEach((b, i) => {
    if (!runner(i)) return;
    const m = grabMove(s.grab, i, inputs[i]!);
    stepBody(b, m.x, m.z, m.jump, dt, { floor, bounds, speed: PHYS.speed * m.speedK });
  });
  separateBodies(s.bodies.filter((_, i) => runner(i)));
  grabPin(s.grab, s.bodies);
  // balls
  for (const ball of s.balls) {
    ball.t++;
    if (ball.t < CC.flight) continue;
    const hit: number[] = [];
    s.bodies.forEach((b, i) => {
      if (!runner(i)) return;
      if (Math.hypot(b.x - ball.tx, b.z - ball.tz) < blastRadius(s) + b.r * 0.5 && b.y < 1.6) {
        s.outAt[i] = s.tick;
        b.stun = 99;
        hit.push(s.slots[i]!);
      }
    });
    s.events.push({ kind: 'boom', x: ball.tx, z: ball.tz, hit });
  }
  s.balls = s.balls.filter((b) => b.t < CC.flight);
  const teamAlive = s.bodies.some((_, i) => runner(i));
  if (!teamAlive) {
    s.finished = true;
    s.soloWon = true;
  } else if (s.tick >= CC.durationTicks) s.finished = true;
}

const runnersPerGunner = (s: CannonState): number => (s.slots.length - s.gunners.length) / Math.max(1, s.gunners.length);

/** Blast radius: wider when a gunner faces more than 3 runners. */
export function blastRadius(s: CannonState): number {
  return CC.blastR * Math.sqrt(Math.max(1, runnersPerGunner(s) / 3));
}

/** Ball position along its arc at progress k∈[0,1]. */
export function ballPos(b: Ball, k: number): { x: number; y: number; z: number } {
  return { x: b.fx + (b.tx - b.fx) * k, y: 1.3 + Math.sin(k * Math.PI) * 6 - k * 1.3, z: b.fz + (b.tz - b.fz) * k };
}

export function cannonResult(s: CannonState, teams: [number[], number[]]): MinigameResult {
  const gunSideIsA = s.gunners.some((g) => teams[0].includes(g));
  return teamResult(teams, gunSideIsA ? s.soloWon : !s.soloWon);
}
