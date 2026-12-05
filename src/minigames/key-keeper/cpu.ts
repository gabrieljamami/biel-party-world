/** CPU (TDD §15.6): keepers maximise distance from the chasers; chasers intercept and fan out. */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { KK, KK_BOXES, isKeeper, keeperActive, type KeyState } from './logic';
import { hopOver, press, seek } from '../kit/common';
import { cpuGrab, isHeld } from '../kit/grab';

const DIRS = 24;

/** seconds to walk straight from a to b at `speed`, wading the river (off the bridges) at the slow speed */
function travel(ax: number, az: number, bx: number, bz: number, speed: number): number {
  const d = Math.hypot(bx - ax, bz - az);
  const lo = Math.min(ax, bx);
  const hi = Math.max(ax, bx);
  const wet = Math.max(0, Math.min(hi, KK.riverHalf) - Math.max(lo, -KK.riverHalf));
  const midZ = (az + bz) / 2;
  const bridged = KK.bridgeZ.some((z) => Math.abs(midZ - z) < KK.bridgeHalfZ);
  const wetLen = hi > lo && !bridged ? (d * wet) / (hi - lo) : 0;
  return (d - wetLen) / speed + wetLen / (speed * KK.riverSpeed);
}

export function keyCpu(s: KeyState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me) return emptyInput();
  if (s.grab && isHeld(s.grab, i)) return cpuGrab(s.grab, s.bodies, i, emptyInput(), d, rng, () => false);
  if (isKeeper(s, i)) {
    if (!keeperActive(s, i)) return emptyInput();
    // score targets all over the field (a grid plus a ring around the keeper) by the worst time margin
    // along the straight path there: the keeper runs through open lanes around the chasers instead of
    // into a corner. Walls, crowds and tall crates cost a little; keeping the current heading is a bonus.
    const chasers = s.bodies.filter((_, j) => !isKeeper(s, j));
    const sp = Math.hypot(me.vx, me.vz);
    let best = { x: me.x, z: me.z };
    let bestScore = -Infinity;
    const consider = (x: number, z: number) => {
      if (Math.abs(x) > KK.halfX - 0.7 || Math.abs(z) > KK.halfZ - 0.7) return;
      for (const o of KK.obstacles) if (o.top > 1.2 && Math.abs(o.x - x) < o.hx + 0.5 && Math.abs(o.z - z) < o.hz + 0.5) return;
      let pathMargin = Infinity;
      let climbs = 0;
      const steps = Math.max(2, Math.ceil(Math.hypot(x - me.x, z - me.z) / 1.1));
      for (let j = 1; j <= steps; j++) {
        const px = me.x + ((x - me.x) * j) / steps;
        const pz = me.z + ((z - me.z) * j) / steps;
        // tall crates block the lane; low ones and bridges mean a (slower) hop
        for (const o of KK.obstacles) {
          if (Math.abs(o.x - px) > o.hx + 0.45 || Math.abs(o.z - pz) > o.hz + 0.45) continue;
          if (o.top - me.y > 1.2) return;
          climbs++;
        }
        if (j % Math.max(1, Math.floor(steps / 4)) !== 0 && j !== steps) continue;
        const tMe = travel(me.x, me.z, px, pz, KK.soloSpeed);
        for (const c of chasers) pathMargin = Math.min(pathMargin, travel(c.x, c.z, px, pz, 6) - tMe);
      }
      let crowd = 0;
      // only nearby chasers count as a crowd (far ones must not push the keeper into a corner)
      for (const c of chasers) crowd += Math.max(0, 1 / Math.max(1, Math.hypot(c.x - x, c.z - z)) - 1 / 6);
      const wall = Math.max(0, 4 - (KK.halfX - Math.abs(x))) + Math.max(0, 4 - (KK.halfZ - Math.abs(z)));
      const dx = x - me.x;
      const dz = z - me.z;
      const dl = Math.hypot(dx, dz) || 1;
      const heading = sp > 1 ? ((dx * me.vx + dz * me.vz) / (dl * sp)) * 0.35 : 0;
      const score = Math.min(pathMargin, 1.6) * 4 - crowd * 3 - wall * 1.1 + heading - dl * 0.02 - Math.min(climbs, 3) * 0.15;
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
    };
    for (let gx = -KK.halfX + 1.2; gx <= KK.halfX - 1.2; gx += 2.2) for (let gz = -KK.halfZ + 1.2; gz <= KK.halfZ - 1.2; gz += 2.2) consider(gx, gz);
    for (let k = 0; k < DIRS; k++) {
      const a = (k / DIRS) * Math.PI * 2;
      consider(me.x + Math.cos(a) * 1.8, me.z + Math.sin(a) * 1.8);
    }
    return hopOver(seek(me, best.x, best.z, 0.05), me, KK_BOXES);
  }
  // chaser: intercept the nearest keeper; chasers on the same keeper fan out to surround
  let target = -1;
  let bestD = Infinity;
  s.bodies.forEach((b, j) => {
    if (!keeperActive(s, j)) return;
    const dd = Math.hypot(b.x - me.x, b.z - me.z);
    if (dd < bestD) {
      bestD = dd;
      target = j;
    }
  });
  if (target < 0) return emptyInput();
  const solo = s.bodies[target]!;
  const chasers = s.slots.filter((_, j) => !isKeeper(s, j));
  const k = chasers.indexOf(slot);
  const dist = bestD;
  const t = Math.min(0.35, dist / 12);
  const off = dist > 3 ? ((k % 4) - 1.5) * 1.1 : 0;
  const px = solo.x + solo.vx * t;
  const pz = solo.z + solo.vz * t;
  // offset perpendicular to the line chaser→target
  const nx = -(pz - me.z) / (dist || 1);
  const nz = (px - me.x) / (dist || 1);
  const out = seek(me, px + nx * off, pz + nz * off, 0.02);
  // follow a keeper up onto a crate or bridge
  if (solo.y > me.y + 0.5 && dist < 2.2 && me.grounded) return hopOver(press(out, 'a'), me, KK_BOXES);
  return hopOver(out, me, KK_BOXES);
}
