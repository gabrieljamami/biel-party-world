/** CPU (TDD §15.6): hop to the lane whose next crab arrives latest; jump if trapped. */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { CPU_DRIVER } from '../../config/balance';
import { CS2, crabEta, laneOf, laneZ, type CrabState } from './logic';
import { seek, press } from '../kit/common';
import { cpuGrab, rivals } from '../kit/grab';

export function crabCpu(s: CrabState, slot: number, d: Difficulty, _rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.outAt[i]! >= 0) return emptyInput();
  const delay = CPU_DRIVER[d].delayTicks / 60;
  const lead = delay + 0.2;
  // compensate the view delay with our own momentum (we know where we were heading)
  const pz = me.z + me.vz * delay * 0.5;
  const px = me.x + me.vx * delay * 0.5;
  const here = laneOf(pz);
  let bestLane = here;
  let bestScore = -Infinity;
  for (let l = 0; l < CS2.lanes; l++) {
    const travel = (Math.abs(laneZ(l) - pz) / 6) * 1.1;
    const eta = Math.min(4, crabEta(s, l, me.x)) - lead;
    // must arrive before anything in the lanes we cross hits us
    let safePath = true;
    const lo = Math.min(l, here);
    const hi = Math.max(l, here);
    for (let k = lo + 1; k < hi; k++) if (crabEta(s, k, me.x) - lead < travel) safePath = false;
    const score = eta - Math.abs(l - here) * 0.25 - (safePath ? 0 : 3) - Math.abs(l - 2) * 0.05;
    if (score > bestScore) {
      bestScore = score;
      bestLane = l;
    }
  }
  const out = seek({ x: px, z: pz }, px * 0.9, laneZ(bestLane), 0.35);
  const etaHere = crabEta(s, here, me.x) - lead;
  if (me.grounded && etaHere < -0.08 && etaHere > -0.3 && bestLane === here) press(out);
  // only grab when our own lane is clear for a while (holders can't jump)
  if (etaHere < 1.5) return out;
  return cpuGrab(s.grab, s.bodies, i, out, d, _rng, rivals(s.team), (j) => s.outAt[j]! < 0);
}
