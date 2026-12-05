/** CPU (TDD §15.5): gunners lead the nearest target; runners flee predicted impact points. */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { CC, isGunner, blastRadius, type CannonState } from './logic';
import { seek, press } from '../kit/common';

export function cannonCpu(s: CannonState, slot: number, _d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.outAt[i]! >= 0) return emptyInput();
  const f = s.field;
  const g = s.gunners.indexOf(slot);
  if (g >= 0) {
    const r = s.reticles[g]!;
    // several gunners: each prefers targets on its own share of the field
    const share = s.gunners.length > 1 ? -f.halfX + ((g + 0.5) * 2 * f.halfX) / s.gunners.length : 0;
    let target: { x: number; z: number } | null = null;
    let bestD = Infinity;
    let bestScore = Infinity;
    s.bodies.forEach((b, k) => {
      if (isGunner(s, k) || s.outAt[k]! >= 0) return;
      const lead = CC.flight / 60;
      const px = b.x + b.vx * lead;
      const pz = b.z + b.vz * lead;
      const d = Math.hypot(px - r.x, pz - r.z);
      const score = d + (s.gunners.length > 1 ? Math.abs(px - share) * 0.4 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestD = d;
        target = { x: px, z: pz };
      }
    });
    if (!target) return emptyInput();
    const t = target as { x: number; z: number };
    const out = seek(r, t.x, t.z, 0.1);
    if (bestD < blastRadius(s) * 0.9 && s.cooldowns[g] === 0) press(out);
    return out;
  }
  // runner: flee incoming balls, keep away from the reticles, stay spread
  let fx = 0;
  let fz = 0;
  const blast = blastRadius(s);
  for (const b of s.balls) {
    const d = Math.hypot(me.x - b.tx, me.z - b.tz);
    if (d < blast + 0.8) {
      const w = (blast + 0.8 - d) * 3;
      fx += ((me.x - b.tx) / (d || 0.1)) * w;
      fz += ((me.z - b.tz) / (d || 0.1)) * w;
    }
  }
  for (const r of s.reticles) {
    const dr = Math.hypot(me.x - r.x, me.z - r.z);
    if (dr < 3) {
      fx += ((me.x - r.x) / (dr || 0.1)) * (3 - dr);
      fz += ((me.z - r.z) / (dr || 0.1)) * (3 - dr);
    }
  }
  for (const [k, o] of s.bodies.entries()) {
    if (k === i || isGunner(s, k)) continue;
    const d = Math.hypot(me.x - o.x, me.z - o.z);
    if (d < 2) {
      fx += ((me.x - o.x) / (d || 0.1)) * (2 - d) * 0.5;
      fz += ((me.z - o.z) / (d || 0.1)) * (2 - d) * 0.5;
    }
  }
  // walls push back in
  fx -= Math.sign(me.x) * Math.max(0, Math.abs(me.x) - f.halfX + 1.2) * 2;
  fz -= Math.sign(me.z) * Math.max(0, Math.abs(me.z) - f.halfZ + 1.2) * 2;
  if (Math.hypot(fx, fz) < 0.2) fx += rng.range(-0.3, 0.3);
  return seek(me, me.x + fx, me.z + fz, 0.15);
}
