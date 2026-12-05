/** CPU (TDD §15.6): approach the nearest rival from the centre side, punch in range, keep off the edge. */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { BB2, type BrawlState } from './logic';
import { seek, press } from '../kit/common';
import { cpuGrab, isHolding, rivals } from '../kit/grab';

export function brawlCpu(s: BrawlState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.outAt[i]! >= 0) return emptyInput();
  const canHit = rivals(s.team);
  const r = Math.hypot(me.x, me.z);
  // carrying someone: walk them to the rim and throw them off
  if (s.grab && isHolding(s.grab, i)) {
    const out = seek(me, (me.x / (r || 1)) * s.radius, (me.z / (r || 1)) * s.radius, 0);
    if (r > s.radius - 1.6) press(out, 'c');
    return out;
  }
  if (r > s.radius - 1.1) return seek(me, 0, 0, 0.1);
  let target = -1;
  let best = Infinity;
  s.bodies.forEach((o, j) => {
    if (j === i || s.outAt[j]! >= 0 || !canHit(i, j)) return;
    const dd = Math.hypot(o.x - me.x, o.z - me.z);
    if (dd < best) {
      best = dd;
      target = j;
    }
  });
  if (target < 0) return emptyInput();
  const o = s.bodies[target]!;
  // dodge a rival winding up right in front of us
  const ot = s.punchT[target]!;
  if (ot >= 0 && ot < BB2.activeFrom && best < BB2.reach + 0.6 && rng.chance(0.5)) {
    const side = { x: -(o.z - me.z), z: o.x - me.x };
    const k = me.x * side.x + me.z * side.z > 0 ? -1 : 1; // sidestep toward the centre
    return seek(me, me.x + side.x * k, me.z + side.z * k, 0.05);
  }
  // stand on the centre side of the rival so punches push them outwards
  const orr = Math.hypot(o.x, o.z) || 1;
  const gx = o.x - (o.x / orr) * 0.95;
  const gz = o.z - (o.z / orr) * 0.95;
  const out = seek(me, gx, gz, 0.1);
  if (best < 0.4 + BB2.reach * 0.5) {
    // close enough: face the rival
    const dd = best || 1;
    out.move.x = ((o.x - me.x) / dd) * 0.3;
    out.move.y = (-(o.z - me.z) / dd) * 0.3;
  }
  const fx = Math.sin(me.facing);
  const fz = Math.cos(me.facing);
  const facing = best > 0.05 ? ((o.x - me.x) * fx + (o.z - me.z) * fz) / best : 1;
  if (best < BB2.reach + 0.25 && facing > 0.6 && s.cd[i] === 0) press(out);
  // rivals already near the rim are worth grabbing and throwing
  if (orr > s.radius - 2.2) return cpuGrab(s.grab, s.bodies, i, out, d, rng, (a, b) => canHit(a, b) && s.armor[b]! >= 1, (j) => s.outAt[j]! < 0);
  return out;
}
