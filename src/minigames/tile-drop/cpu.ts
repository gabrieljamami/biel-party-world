/**
 * CPU: keep hopping to fresh tiles. Prefer untouched tiles with untouched neighbours, away from
 * crowds and the edge, with a tile below as a safety net; jump the gaps. With nothing left to reach
 * on this floor, drop through a gap above a good tile. While falling, steer onto a solid tile below.
 */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { CPU_DRIVER } from '../../config/balance';
import { TD, floorOfY, floorY, tileAt, tileCenter, solidAt, tdHalf, type TileDropState } from './logic';
import { seek, press } from '../kit/common';
import { cpuGrab, isHolding, rivals } from '../kit/grab';

/** an untouched tile (or one with enough fuse left to still be worth landing on) */
function fresh(s: TileDropState, k: number, i: number, minFuse: number): boolean {
  const t = s.floors[k]![i]!;
  return t.state === 0 || (t.state === 1 && t.t > minFuse);
}

function neighbours(s: TileDropState, i: number): number[] {
  const c = i % s.n;
  const r = Math.floor(i / s.n);
  const out: number[] = [];
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const nc = c + dc;
    const nr = r + dr;
    if (nc >= 0 && nr >= 0 && nc < s.n && nr < s.n) out.push(nr * s.n + nc);
  }
  return out;
}

/** score a tile of floor k as a place to go next */
function tileScore(s: TileDropState, k: number, i: number, me: number, fromX: number, fromZ: number): number {
  const c = tileCenter(s, k, i);
  const freshN = neighbours(s, i).filter((j) => s.floors[k]![j]!.state === 0).length;
  const crowd = s.bodies.filter((b, j) => j !== me && s.outAt[j]! < 0 && floorOfY(b.y) === k && Math.hypot(b.x - c.x, b.z - c.z) < 2.2).length;
  const below = solidAt(s, k + 1, c.x, c.z) ? 1 : 0;
  const dist = Math.hypot(c.x - fromX, c.z - fromZ);
  return freshN * 2.5 + below * 1.5 - crowd * 4 - Math.hypot(c.x, c.z) * 0.15 - dist * 0.3;
}

export function tileDropCpu(s: TileDropState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.outAt[i]! >= 0) return emptyInput();
  const lead = CPU_DRIVER[d].delayTicks;
  const k = floorOfY(me.y);
  // in the air (a hop, or a fall to the floor below): steer onto the best tile we can still land on
  if (!me.grounded) {
    // floorOfY already names the floor we are falling towards
    const land = k;
    if (land >= TD.floors || me.y < floorY(land) - 0.3) return emptyInput();
    // where we come down if we don't steer (the view is old, so this is also where we are by now)
    const dy = me.y - floorY(land);
    const tLand = (me.vy + Math.sqrt(Math.max(0, me.vy * me.vy + 60 * Math.max(0, dy)))) / 30;
    const px = me.x + me.vx * tLand;
    const pz = me.z + me.vz * tLand;
    let best = -1;
    let bestScore = -Infinity;
    s.floors[land]?.forEach((_, t) => {
      if (!fresh(s, land, t, 40)) return;
      const c = tileCenter(s, land, t);
      // air control reaches ~6 units/s × time left; far tiles are risky
      const reach = Math.hypot(c.x - px, c.z - pz);
      if (reach > 6 * tLand + 1.2) return;
      // untouched tiles first (not the one we just hopped off)
      const sc = tileScore(s, land, t, i, px, pz) - reach * 3 + (s.floors[land]![t]!.state === 0 ? 4 : 0);
      if (sc > bestScore) {
        bestScore = sc;
        best = t;
      }
    });
    if (best < 0) return emptyInput();
    const c = tileCenter(s, land, best);
    return seek(me, c.x, c.z, 0.2);
  }
  // carrying someone: throw them towards a gap
  if (s.grab && isHolding(s.grab, i)) return press(emptyInput(), 'c');
  const here = tileAt(s, k, me.x, me.z);
  const hereT = here >= 0 ? s.floors[k]![here]! : null;
  // the tile under us is on a fuse (we touched it): pick the next one in reach
  let best = -1;
  let bestScore = -Infinity;
  const candidates = here >= 0 ? neighbours(s, here) : s.floors[k]!.map((_, t) => t);
  for (const t of candidates) {
    if (!fresh(s, k, t, lead + 50)) continue;
    const sc = tileScore(s, k, t, i, me.x, me.z) + (s.floors[k]![t]!.state === 0 ? 3 : 0);
    if (sc > bestScore) {
      bestScore = sc;
      best = t;
    }
  }
  // diagonal / two-away tiles when the neighbours are gone
  if (best < 0 && here >= 0) {
    s.floors[k]!.forEach((_, t) => {
      if (t === here || !fresh(s, k, t, lead + 60)) return;
      const c = tileCenter(s, k, t);
      if (Math.hypot(c.x - me.x, c.z - me.z) > TD.pitch * 1.5) return;
      const sc = tileScore(s, k, t, i, me.x, me.z);
      if (sc > bestScore) {
        bestScore = sc;
        best = t;
      }
    });
  }
  let out: PlayerInput;
  if (best >= 0) {
    // wait on a fresh tile until its fuse is half gone, then hop on
    const waitHere = hereT && hereT.state === 1 && hereT.t > TD.fuseTicks * 0.55 + lead;
    const c = tileCenter(s, k, best);
    out = waitHere ? seek(me, tileCenter(s, k, here).x, tileCenter(s, k, here).z, 0.25) : seek(me, c.x, c.z, 0.1);
  } else {
    // nothing in reach on this floor: walk off towards a gap over a good tile below
    let target = { x: 0, z: 0 };
    let bs = -Infinity;
    s.floors[k + 1]?.forEach((_, t) => {
      if (!fresh(s, k + 1, t, 60)) return;
      const c = tileCenter(s, k + 1, t);
      const sc = tileScore(s, k + 1, t, i, me.x, me.z) - Math.hypot(c.x - me.x, c.z - me.z) * 0.6;
      if (sc > bs) {
        bs = sc;
        target = c;
      }
    });
    if (bs === -Infinity) target = { x: -Math.sign(me.x) * tdHalf(s) * 0.3, z: -Math.sign(me.z) * tdHalf(s) * 0.3 };
    return seek(me, target.x, target.z, 0.05);
  }
  // jump when the ground just ahead is a gap (and the target tile is beyond it)
  const mx = out.move.x;
  const mz = -out.move.y;
  const len = Math.hypot(mx, mz);
  if (len > 0.3 && best >= 0) {
    // the view is `lead` ticks old: judge the gap from where we are by now
    const ax = me.x + (me.vx * lead) / 60 + (mx / len) * 0.5;
    const az = me.z + (me.vz * lead) / 60 + (mz / len) * 0.5;
    if (!solidAt(s, k, ax, az)) press(out, 'a');
  }
  return cpuGrab(s.grab, s.bodies, i, out, d, rng, rivals(s.team), (j) => s.outAt[j]! < 0 && floorOfY(s.bodies[j]!.y) === k);
}
