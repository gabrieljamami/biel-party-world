/**
 * Bounce Brawl (PRD §5.2 #10, Duel/FFA/teams): punch rivals off the mesa. Punch active frames are
 * 0.25–0.45 s of the clip (TDD §15.6). Bouncers launch players upward. Last one (or last team)
 * standing wins. In team formats teammates can't hit or grab each other, and the smaller side takes
 * less knockback. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { ringSpawn, teamResult } from '../kit/common';
import { makeGrab, grabUpdate, grabMove, grabPin, isHeld, rivals, type GrabState } from '../kit/grab';
import { survivalResult } from '../kit/survival';
import type { MinigameResult } from '../../board/types';

export const BB2 = {
  radius: 4.8,
  activeFrom: 15,
  activeTo: 27,
  cooldown: 38,
  reach: 1.3,
  arc: 0.35, // min cos between facing and the target
  knock: 11,
  knockGrow: 1.5, // extra knock per hit taken (comebacks get riskier)
  lift: 5,
  stun: 0.35,
  punchSpeed: 0.35,
  bouncers: [
    { x: -2.4, z: 0 },
    { x: 2.4, z: 0 },
  ],
  bouncerR: 0.75,
  bounceVy: 15,
  maxTicks: 45 * 60,
};

export type BrawlEvent = { kind: 'punch'; slot: number } | { kind: 'hit'; by: number; slot: number } | { kind: 'bounce'; slot: number; pad: number } | { kind: 'out'; slot: number };

/** mesa radius: wider with 5+ players */
export const brawlRadius = (players: number): number => (players > 4 ? 6.2 : BB2.radius);

export interface BrawlState {
  tick: number;
  slots: number[];
  radius: number;
  /** team per participant (0|1), null in free-for-all / duel */
  team: (0 | 1 | null)[];
  /** knockback taken multiplier (smaller team side < 1) */
  armor: number[];
  grab: GrabState;
  bodies: Body[];
  punchT: number[]; // ticks since the punch started, -1 = none
  cd: number[];
  hitMask: number[]; // bitmask of participants already hit by the current punch
  hits: number[]; // hits taken
  outAt: number[];
  events: BrawlEvent[];
  finished: boolean;
}

export function createBrawl(slots: number[], teams: [number[], number[]] | null = null): BrawlState {
  const team = slots.map((s) => (!teams || !teams[1].length ? null : teams[0].includes(s) ? 0 : 1));
  const size = (t: 0 | 1 | null) => team.filter((x) => x === t).length;
  const armor = team.map((t) => {
    if (t === null) return 1;
    const mine = size(t);
    const other = size(t === 0 ? 1 : 0);
    return mine < other ? mine / other : 1;
  });
  const radius = brawlRadius(slots.length);
  // team formats: each side starts on its own half
  const order = teams && teams[1].length ? [...teams[0], ...teams[1]] : slots;
  return {
    tick: 0,
    slots: slots.slice(),
    radius,
    team,
    armor,
    grab: makeGrab(slots.length),
    bodies: slots.map((slot) => {
      const p = ringSpawn(slots.length, radius * 0.62, order.indexOf(slot));
      const b = makeBody(p.x, p.z);
      b.facing = Math.atan2(-p.x, -p.z);
      return b;
    }),
    punchT: slots.map(() => -1),
    cd: slots.map(() => 0),
    hitMask: slots.map(() => 0),
    hits: slots.map(() => 0),
    outAt: slots.map(() => -1),
    events: [],
    finished: false,
  };
}

/** true while one side (or one player) is left */
function decided(s: BrawlState): boolean {
  const alive = s.outAt.map((t, i) => (t < 0 ? i : -1)).filter((i) => i >= 0);
  if (alive.length <= 1) return true;
  if (s.team[0] === null) return false;
  return alive.every((i) => s.team[i] === s.team[alive[0]!]);
}

export function stepBrawl(s: BrawlState, inputs: readonly Readonly<PlayerInput>[], _rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const R = s.radius;
  const floor = (x: number, z: number) => (x * x + z * z <= R * R ? 0 : null);
  const canHit = rivals(s.team);
  // the smaller side can't be grabbed (three grabbers would just carry the solo off)
  const canGrab = (i: number, j: number) => canHit(i, j) && s.armor[j]! >= 1;
  grabUpdate(s.grab, s.bodies, inputs, dt, canGrab, (i) => s.outAt[i]! < 0);
  s.bodies.forEach((b, i) => {
    if (s.outAt[i]! >= 0) return;
    const inp = inputs[i]!;
    const held = isHeld(s.grab, i);
    if (s.cd[i]! > 0) s.cd[i]!--;
    if (inp.a.pressed && s.cd[i] === 0 && b.stun <= 0 && !held && s.grab.holding[i]! < 0) {
      s.punchT[i] = 0;
      s.cd[i] = BB2.cooldown;
      s.hitMask[i] = 0;
      s.events.push({ kind: 'punch', slot: s.slots[i]! });
    } else if (s.punchT[i]! >= 0) {
      s.punchT[i]!++;
      if (s.punchT[i]! > BB2.activeTo) s.punchT[i] = -1;
    }
    const punching = s.punchT[i]! >= 0;
    const m = grabMove(s.grab, i, inp, 'b');
    stepBody(b, m.x, m.z, m.jump, dt, { floor, speed: (punching ? PHYS.speed * BB2.punchSpeed : PHYS.speed) * m.speedK });
    // bouncers
    if (b.grounded && !held) {
      BB2.bouncers.forEach((p, k) => {
        if (Math.hypot(b.x - p.x, b.z - p.z) < BB2.bouncerR) {
          b.vy = BB2.bounceVy;
          b.grounded = false;
          s.events.push({ kind: 'bounce', slot: s.slots[i]!, pad: k });
        }
      });
    }
    if (!b.alive) {
      s.outAt[i] = s.tick;
      s.punchT[i] = -1;
      s.events.push({ kind: 'out', slot: s.slots[i]! });
    }
  });
  // punches resolve after movement: detect every hit first, then apply them together so a
  // simultaneous trade hits both (slot order only orders the events, TDD §6.5)
  const hits: { i: number; j: number; fx: number; fz: number }[] = [];
  s.bodies.forEach((b, i) => {
    const t = s.punchT[i]!;
    if (s.outAt[i]! >= 0 || t < BB2.activeFrom || t > BB2.activeTo) return;
    const fx = Math.sin(b.facing);
    const fz = Math.cos(b.facing);
    s.bodies.forEach((o, j) => {
      if (j === i || s.outAt[j]! >= 0 || s.hitMask[i]! & (1 << j) || !canHit(i, j)) return;
      const dx = o.x - b.x;
      const dz = o.z - b.z;
      const d = Math.hypot(dx, dz);
      if (d > BB2.reach + o.r || Math.abs(o.y - b.y) > 1.2) return;
      if (d > 0.05 && (dx * fx + dz * fz) / d < BB2.arc) return;
      hits.push({ i, j, fx, fz });
    });
  });
  for (const { i, j, fx, fz } of hits) {
    const o = s.bodies[j]!;
    s.hitMask[i]! |= 1 << j;
    s.hits[j]!++;
    // smaller side: takes less knockback and punches harder
    const k = ((BB2.knock + BB2.knockGrow * (s.hits[j]! - 1)) * s.armor[j]!) / Math.sqrt(s.armor[i]!);
    o.kx = fx * k;
    o.kz = fz * k;
    o.vy = Math.max(o.vy, BB2.lift);
    o.grounded = false;
    o.stun = BB2.stun;
    s.punchT[j] = -1;
    s.events.push({ kind: 'hit', by: s.slots[i]!, slot: s.slots[j]! });
  }
  separateBodies(s.bodies.filter((_, i) => s.outAt[i]! < 0));
  grabPin(s.grab, s.bodies);
  if (decided(s) || s.tick >= BB2.maxTicks) s.finished = true;
}

export function brawlResult(s: BrawlState, teams: [number[], number[]] | null = null): MinigameResult {
  if (!teams || !teams[1].length || s.team[0] === null) return survivalResult(s.slots, s.outAt);
  // share of each side still standing (a lone solo who survives beats 1 of 3 left)
  const alive = (t: number[]) => t.filter((slot) => s.outAt[s.slots.indexOf(slot)]! < 0).length / Math.max(1, t.length);
  const hits = (t: number[]) => t.reduce((a, slot) => a + s.hits[s.slots.indexOf(slot)]!, 0) / Math.max(1, t.length);
  const a = alive(teams[0]);
  const b = alive(teams[1]);
  if (a !== b) return teamResult(teams, a > b);
  const ha = hits(teams[0]);
  const hb = hits(teams[1]);
  if (ha !== hb) return teamResult(teams, ha < hb);
  return { placements: [[...teams[0], ...teams[1]]], winners: [] };
}
