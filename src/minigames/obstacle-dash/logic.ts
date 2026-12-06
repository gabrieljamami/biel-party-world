/**
 * Obstacle Dash ("Pista Maluca", FFA race). A straight course run up the screen (−Z), section by
 * section: spinning logs over a slime pit (fall in and you wade up a ramp at the end), spinner bars
 * and swinging pendulum balls, sliding walls that only leave small gaps and a pair of doors that
 * keep closing, then a slippery uphill slope with big balls rolling down at you. First to the finish
 * line wins; the race ends when everyone is in, or some seconds after the first finisher.
 * "d" below is distance along the course (d = −z). Moving parts are pure functions of the tick;
 * only the rolling balls use the rng. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, sphereVsBody, PHYS, type AABB, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, type GrabState } from '../kit/grab';
import { placementsByScore } from '../kit/common';
import type { MinigameResult } from '../../board/types';

export const OD = {
  /** section boundaries along the course */
  logsFrom: 8,
  logsTo: 24,
  spinFrom: 26,
  wallsFrom: 48,
  slopeFrom: 68,
  slopeTo: 92,
  finish: 94,
  end: 100,
  /** slime pit under the logs: deep at the start, a ramp back up to the course at the end */
  pitY: -2.4,
  pitRampFrom: 12,
  pitSpeed: 0.6,
  logHalf: 0.6,
  logDrift: 1.7,
  spinLen: 2.6,
  spinOmega: 1.9,
  spinTop: 0.85,
  pendPivot: 9,
  pendLen: 8,
  pendR: 1.2,
  pendAmp: 0.85,
  pendOmega: 2.0,
  wallH: 2.6,
  wallThick: 1,
  /** total gap per sliding wall row (shared between the middle and the two ends) */
  wallGap: 1.4,
  wallOmega: 1.25,
  doorD: 64,
  doorOpen: 4,
  /** door cycle (s): open, closing, closed, opening */
  doorCycle: [2.2, 0.5, 1.3, 0.5],
  slopeTop: 5,
  slopeAccel: 12,
  slopeSlide: 1.4,
  ballSpeed: 7,
  ballEveryStart: 70,
  ballEveryEnd: 38,
  /** after the first finisher, the others have this long */
  graceTicks: 15 * 60,
  maxTicks: 110 * 60,
  hitCd: 0.7,
  /** landing from a jump costs a little speed: running beats hopping */
  landLag: 0.22,
};

export interface Ball {
  x: number;
  d: number;
  r: number;
}

export interface Course {
  halfW: number;
  logs: { x: number; drift: number }[];
  spinners: { x: number; d: number; dir: 1 | -1; phase: number }[];
  pendulums: { d: number; phase: number }[];
  walls: { d: number; phase: number }[];
}

export type OdEvent = { kind: 'finish'; slot: number; place: number } | { kind: 'hit'; slot: number; by: 'spin' | 'pend' | 'ball' } | { kind: 'splash'; slot: number } | { kind: 'ball' };

export interface DashState {
  tick: number;
  slots: number[];
  course: Course;
  bodies: Body[];
  grab: GrabState;
  balls: Ball[];
  nextBall: number;
  /** tick each player crossed the line, -1 still running */
  finishAt: number[];
  /** furthest distance reached (placement for those who don't finish) */
  best: number[];
  hitCd: number[];
  lag: number[];
  firstFinish: number;
  events: OdEvent[];
  finished: boolean;
}

export const dOf = (b: Pick<Body, 'z'>): number => -b.z;

export function makeCourse(players: number): Course {
  const halfW = players > 4 ? 8 : 6;
  const nLogs = players > 4 ? 4 : 3;
  const w = (halfW * 2) / nLogs;
  const logs = Array.from({ length: nLogs }, (_, k) => ({ x: -halfW + (k + 0.5) * w, drift: (k % 2 === 0 ? 1 : -1) * OD.logDrift }));
  const spinners: Course['spinners'] = [
    { x: -halfW / 2, d: 30, dir: 1, phase: 0 },
    { x: halfW / 2, d: 30, dir: -1, phase: 0.8 },
    { x: 0, d: 39.5, dir: 1, phase: 1.6 },
  ];
  if (players > 4) spinners.push({ x: -halfW * 0.78, d: 39.5, dir: -1, phase: 2.4 }, { x: halfW * 0.78, d: 39.5, dir: -1, phase: 0.3 });
  return {
    halfW,
    logs,
    spinners,
    pendulums: [
      { d: 34.5, phase: 0 },
      { d: 44, phase: 2.1 },
    ],
    walls: [
      { d: 51, phase: 0 },
      { d: 55.5, phase: 2.0 },
      { d: 60, phase: 4.1 },
    ],
  };
}

const sec = (tick: number) => tick / 60;

/** Course floor height at distance d (logs are boxes on top of this), or null past the ends. */
export function floorAt(d: number): number | null {
  if (d < -1 || d > OD.end) return null;
  if (d >= OD.logsFrom && d < OD.logsTo) {
    if (d < OD.pitRampFrom) return OD.pitY;
    return OD.pitY * (1 - (d - OD.pitRampFrom) / (OD.logsTo - OD.pitRampFrom));
  }
  if (d >= OD.slopeFrom && d < OD.slopeTo) return (OD.slopeTop * (d - OD.slopeFrom)) / (OD.slopeTo - OD.slopeFrom);
  if (d >= OD.slopeTo) return OD.slopeTop;
  return 0;
}

export const inPit = (b: Pick<Body, 'y' | 'z'>): boolean => dOf(b) >= OD.logsFrom && dOf(b) < OD.logsTo && b.y < -0.3;

/** spinner bar angle (in the x/z plane, from +x towards +z) */
export const spinAngle = (sp: Course['spinners'][number], tick: number): number => sp.phase + sp.dir * OD.spinOmega * sec(tick);

/** pendulum swing angle and ball centre */
export function pendBall(p: Course['pendulums'][number], tick: number): { x: number; y: number; z: number; vx: number } {
  const w = OD.pendOmega * sec(tick) + p.phase;
  const th = OD.pendAmp * Math.sin(w);
  const thDot = OD.pendAmp * Math.cos(w) * OD.pendOmega;
  return { x: OD.pendLen * Math.sin(th), y: OD.pendPivot - OD.pendLen * Math.cos(th), z: -p.d, vx: OD.pendLen * Math.cos(th) * thDot };
}

/** sliding wall row: how far each block has moved in from its side (0 = middle gap open, wallGap = ends open) */
export const wallShift = (w: Course['walls'][number], tick: number): number => OD.wallGap * (0.5 + 0.5 * Math.sin(OD.wallOmega * sec(tick) + w.phase));

/** door gap in the middle (0 = closed) */
export function doorGap(tick: number): number {
  const [open, closing, closed, opening] = OD.doorCycle as [number, number, number, number];
  const u = sec(tick) % (open + closing + closed + opening);
  if (u < open) return OD.doorOpen;
  if (u < open + closing) return OD.doorOpen * (1 - (u - open) / closing);
  if (u < open + closing + closed) return 0;
  return Math.max(0, OD.doorOpen * ((u - open - closing - closed) / opening));
}

/** The sliding-wall gaps of a row as [x centre, width] (middle and both ends). */
export function wallGaps(c: Course, w: Course['walls'][number], tick: number): [number, number][] {
  const o = wallShift(w, tick);
  const mid = OD.wallGap * 2 - 2 * o;
  return [
    [0, mid],
    [-c.halfW + o / 2, o],
    [c.halfW - o / 2, o],
  ];
}

/** Every solid box this tick: logs, spinner pillars, wall rows and doors. */
export function courseBoxes(c: Course, tick: number): AABB[] {
  const out: AABB[] = [];
  for (const l of c.logs) out.push({ minX: l.x - OD.logHalf, maxX: l.x + OD.logHalf, minY: -4, maxY: 0, minZ: -OD.logsTo, maxZ: -OD.logsFrom });
  for (const s of c.spinners) out.push({ minX: s.x - 0.35, maxX: s.x + 0.35, minY: 0, maxY: 1.4, minZ: -s.d - 0.35, maxZ: -s.d + 0.35 });
  const t2 = OD.wallThick / 2;
  for (const w of c.walls) {
    const o = wallShift(w, tick);
    const blk = c.halfW - OD.wallGap;
    out.push({ minX: -c.halfW + o, maxX: -c.halfW + o + blk, minY: 0, maxY: OD.wallH, minZ: -w.d - t2, maxZ: -w.d + t2 });
    out.push({ minX: c.halfW - o - blk, maxX: c.halfW - o, minY: 0, maxY: OD.wallH, minZ: -w.d - t2, maxZ: -w.d + t2 });
  }
  const g = doorGap(tick) / 2;
  out.push({ minX: -c.halfW - 1, maxX: -g, minY: 0, maxY: OD.wallH, minZ: -OD.doorD - t2, maxZ: -OD.doorD + t2 });
  out.push({ minX: g, maxX: c.halfW + 1, minY: 0, maxY: OD.wallH, minZ: -OD.doorD - t2, maxZ: -OD.doorD + t2 });
  return out;
}

export function createDash(slots: number[]): DashState {
  const course = makeCourse(slots.length);
  const n = slots.length;
  const perRow = Math.min(n, 4);
  const bodies = slots.map((_, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const span = course.halfW * 1.4;
    const x = perRow === 1 ? 0 : -span / 2 + (col / (perRow - 1)) * span;
    const b = makeBody(x, -(2 + row * 1.8));
    b.facing = Math.PI;
    return b;
  });
  return {
    tick: 0,
    slots: slots.slice(),
    course,
    bodies,
    grab: makeGrab(n),
    balls: [],
    nextBall: 60,
    finishAt: slots.map(() => -1),
    best: bodies.map((b) => dOf(b)),
    hitCd: slots.map(() => 0),
    lag: slots.map(() => 0),
    firstFinish: -1,
    events: [],
    finished: false,
  };
}

function knock(s: DashState, i: number, kx: number, kz: number, vy: number, stun: number, by: 'spin' | 'pend' | 'ball'): void {
  const b = s.bodies[i]!;
  b.kx = kx;
  b.kz = kz;
  if (vy > 0) {
    b.vy = Math.max(b.vy, vy);
    b.grounded = false;
  }
  b.stun = Math.max(b.stun, stun);
  s.hitCd[i] = OD.hitCd;
  s.events.push({ kind: 'hit', slot: s.slots[i]!, by });
}

function hazards(s: DashState, i: number): void {
  const b = s.bodies[i]!;
  if (s.hitCd[i]! > 0) return;
  const d = dOf(b);
  const c = s.course;
  // spinner bars (knee height: jump them)
  if (b.y < OD.spinTop) {
    for (const sp of c.spinners) {
      const rx = b.x - sp.x;
      const rz = b.z + sp.d;
      if (rx * rx + rz * rz > (OD.spinLen + b.r) ** 2) continue;
      const a = spinAngle(sp, s.tick);
      const ux = Math.cos(a);
      const uz = Math.sin(a);
      const perp = Math.abs(rx * uz - rz * ux);
      if (perp > 0.22 + b.r) continue;
      // pushed along the bar's motion at that point
      const w = sp.dir;
      let tx = -rz * w;
      let tz = rx * w;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      knock(s, i, tx * 11, tz * 11, 3, 0.35, 'spin');
      return;
    }
  }
  // pendulum balls
  for (const p of c.pendulums) {
    if (Math.abs(d - p.d) > OD.pendR + 1) continue;
    const ball = pendBall(p, s.tick);
    if (!sphereVsBody(ball.x, ball.y, ball.z, OD.pendR, b)) continue;
    const dir = Math.abs(ball.vx) > 1 ? Math.sign(ball.vx) : Math.sign(b.x - ball.x) || 1;
    knock(s, i, dir * 17, 3, 6, 0.5, 'pend');
    return;
  }
  // rolling balls on the slope
  for (const ball of s.balls) {
    const y = (floorAt(ball.d) ?? 0) + ball.r;
    if (!sphereVsBody(ball.x, y, -ball.d, ball.r, b)) continue;
    knock(s, i, (Math.sign(b.x - ball.x) || 1) * 4, 12, 5, 0.5, 'ball');
    return;
  }
}

export function stepDash(s: DashState, inputs: readonly Readonly<PlayerInput>[], rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const c = s.course;
  // balls roll down the slope
  for (const ball of s.balls) ball.d -= OD.ballSpeed * dt;
  s.balls = s.balls.filter((ball) => ball.d > OD.slopeFrom - 2);
  if (s.tick >= s.nextBall) {
    const k = Math.min(1, s.tick / (60 * 60));
    const big = rng.chance(0.3);
    const r = big ? 1.6 : 1.1;
    s.balls.push({ x: rng.range(-c.halfW + r, c.halfW - r), d: OD.slopeTo + 0.5, r });
    s.nextBall = s.tick + Math.round(OD.ballEveryStart + (OD.ballEveryEnd - OD.ballEveryStart) * k) + rng.int(0, 20);
    s.events.push({ kind: 'ball' });
  }
  const boxes = courseBoxes(c, s.tick);
  const running = (i: number) => s.finishAt[i]! < 0;
  grabUpdate(s.grab, s.bodies, inputs, dt, () => true, running);
  s.bodies.forEach((b, i) => {
    s.hitCd[i] = Math.max(0, s.hitCd[i]! - dt);
    s.lag[i] = Math.max(0, s.lag[i]! - dt);
    let m = grabMove(s.grab, i, inputs[i]!);
    if (!running(i)) m = { x: 0, z: b.z > -(OD.end - 3) ? -0.6 : 0, jump: false, speedK: 0.6 };
    const d0 = dOf(b);
    const wasGrounded = b.grounded;
    const wasPit = inPit(b);
    const onSlope = d0 >= OD.slopeFrom && d0 < OD.slopeTo && b.y > -0.5;
    let speed = PHYS.speed * m.speedK;
    if (wasPit) speed *= OD.pitSpeed;
    if (s.lag[i]! > 0) speed *= 0.55;
    stepBody(b, m.x, m.z, m.jump, dt, {
      floor: (_x, z) => floorAt(-z),
      boxes,
      bounds: { minX: -c.halfW, maxX: c.halfW, minZ: -OD.end, maxZ: 1 },
      speed,
      accel: onSlope ? OD.slopeAccel : undefined,
    });
    b.alive = true;
    // keep feet on the ground walking down a slope
    const g = floorAt(dOf(b));
    if (!b.grounded && wasGrounded && b.vy <= 0 && g !== null && b.y - g < 0.35 && b.y > g) {
      b.y = g;
      b.vy = 0;
      b.grounded = true;
    }
    if (b.grounded && !wasGrounded && s.lag[i]! <= 0 && b.stun <= 0) s.lag[i] = OD.landLag;
    if (!wasPit && inPit(b)) s.events.push({ kind: 'splash', slot: s.slots[i]! });
    const d = dOf(b);
    // standing on a spinning log carries you sideways
    if (b.grounded && d >= OD.logsFrom && d < OD.logsTo && Math.abs(b.y) < 0.05) {
      const log = c.logs.find((l) => Math.abs(b.x - l.x) <= OD.logHalf + b.r);
      if (log) b.x = Math.max(-c.halfW + b.r, Math.min(c.halfW - b.r, b.x + log.drift * dt));
    }
    // the slime slope slides you back down
    if (b.grounded && d >= OD.slopeFrom && d < OD.slopeTo) b.z += OD.slopeSlide * dt;
    if (running(i)) {
      hazards(s, i);
      s.best[i] = Math.max(s.best[i]!, dOf(b));
      if (dOf(b) >= OD.finish) {
        s.finishAt[i] = s.tick;
        if (s.firstFinish < 0) s.firstFinish = s.tick;
        s.events.push({ kind: 'finish', slot: s.slots[i]!, place: s.finishAt.filter((t) => t >= 0).length });
      }
    }
  });
  separateBodies(s.bodies);
  grabPin(s.grab, s.bodies);
  const allIn = s.finishAt.every((t) => t >= 0);
  if (allIn || s.tick >= OD.maxTicks || (s.firstFinish >= 0 && s.tick - s.firstFinish >= OD.graceTicks)) s.finished = true;
}

/** Ticks left before the race closes (after the first finisher), or -1. */
export function graceLeft(s: DashState): number {
  return s.firstFinish < 0 ? -1 : Math.max(0, OD.graceTicks - (s.tick - s.firstFinish));
}

export function dashResult(s: DashState): MinigameResult {
  return placementsByScore(s.slots, (slot) => {
    const i = s.slots.indexOf(slot);
    const t = s.finishAt[i]!;
    return t >= 0 ? 1e6 - t : Math.floor(s.best[i]! * 10);
  });
}
