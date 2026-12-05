/** CPU: flee to the safest tile (most ticks until it fires), jump when caught (TDD §15.5). */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { CPU_DRIVER } from '../../config/balance';
import { SF, tileAt, tileCenter, type SpikeState } from './logic';
import { PHYS } from '../kit/physics';
import { seek, press } from '../kit/common';
import { cpuGrab } from '../kit/grab';

/** ticks until a tile is dangerous (0 = now), large if idle */
function danger(s: SpikeState, i: number): number {
  const t = s.tiles[i]!;
  if (t.phase === 2) return 0;
  if (t.phase === 1) return t.t;
  return 999;
}

export function spikeCpu(s: SpikeState, slot: number, d: Difficulty, _rng: Rng): PlayerInput {
  // the view is delayed: anticipate most of it
  const lead = Math.round(CPU_DRIVER[d].delayTicks * 0.8);
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.outAt[i]! >= 0) return emptyInput();
  const here = tileAt(me.x, me.z);
  let best = here;
  let bestScore = -Infinity;
  for (let k = 0; k < s.tiles.length; k++) {
    const c = tileCenter(k);
    const dist = Math.hypot(c.x - me.x, c.z - me.z);
    const travelTicks = (dist / PHYS.speed) * 60;
    const safe = danger(s, k);
    if (safe < 900 && safe - lead < travelTicks + 6) continue; // can't get there in time
    const crowd = s.bodies.filter((b, j) => j !== i && s.outAt[j]! < 0 && Math.hypot(b.x - c.x, b.z - c.z) < 1.2).length;
    const score = Math.min(safe, 400) - dist * 6 - crowd * 25 - (Math.abs(c.x) + Math.abs(c.z)) * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  const c = tileCenter(best);
  const out = seek(me, c.x, c.z, 0.25);
  // caught on a tile that fires within a few ticks: jump over it
  if (here >= 0 && me.grounded) {
    const dz = danger(s, here) - lead;
    if (dz > -4 && dz <= 3 && danger(s, here) < 900) press(out);
  }
  void SF;
  // grab rivals standing on a tile that is about to fire
  if (here >= 0 && danger(s, here) < 900) return out;
  return cpuGrab(s.grab, s.bodies, i, out, d, _rng, () => true, (j) => s.outAt[j]! < 0);
}
