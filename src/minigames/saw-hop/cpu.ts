/** CPU: keep to a ring around r≈3, jump when the blade is ω×(reaction) away (TDD §15.5). */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { CPU_DRIVER } from '../../config/balance';
import { timeToArm, type SawState } from './logic';
import { seek, press } from '../kit/common';
import { cpuGrab } from '../kit/grab';

export function sawCpu(s: SawState, slot: number, d: Difficulty, _rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.outAt[i]! >= 0) return emptyInput();
  const lead = (CPU_DRIVER[d].delayTicks * 0.85) / 60;
  const r = Math.hypot(me.x, me.z) || 0.01;
  const a = Math.atan2(me.z, me.x);
  // drift to radius 3, spread from others by angle
  const targetR = 3;
  let out = seek(me, (me.x / r) * targetR, (me.z / r) * targetR, 0.4);
  if (Math.abs(r - targetR) < 0.4) out = emptyInput();
  // time until the arm reaches us, as of "now" (the view is late by ~lead)
  const t = timeToArm(s, a) - lead;
  if (me.grounded && t < 0.3 && t > 0.02) press(out);
  // only grab with plenty of time before the arm comes round (holders can't jump)
  if (t < 1.2) return out;
  return cpuGrab(s.grab, s.bodies, i, out, d, _rng, () => true, (j) => s.outAt[j]! < 0);
}
