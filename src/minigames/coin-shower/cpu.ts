/** CPU: go to the reachable coin whose landing point is ≥ 1.2 from any bomb's landing point (TDD §15.5). */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { CS, type CoinShowerState } from './logic';
import { PHYS, dist2 } from '../kit/physics';
import { seek } from '../kit/common';
import { cpuGrab } from '../kit/grab';

export function coinShowerCpu(s: CoinShowerState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  return cpuGrab(s.grab, s.bodies, i, coinCpu(s, slot), d, rng, () => true);
}

function coinCpu(s: CoinShowerState, slot: number): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me) return emptyInput();
  const bombs = s.items.filter((it) => it.kind === 'bomb');
  // flee an incoming bomb
  for (const b of bombs) {
    const t = b.y / CS.fallSpeed;
    if (t < 0.7 && dist2(me.x, me.z, b.x, b.z) < (CS.blastR + 0.6) ** 2) {
      const dx = me.x - b.x || 0.1;
      const dz = me.z - b.z || 0.1;
      return seek(me, me.x + dx * 3, me.z + dz * 3, 0);
    }
  }
  let best: { x: number; z: number } | null = null;
  let bestCost = Infinity;
  for (const it of s.items) {
    if (it.kind === 'bomb') continue;
    if (bombs.some((b) => dist2(b.x, b.z, it.x, it.z) < 1.2 * 1.2)) continue;
    const d = Math.sqrt(dist2(me.x, me.z, it.x, it.z));
    const travel = d / PHYS.speed;
    const land = it.y / CS.fallSpeed;
    // a rival that is closer gets there first
    const rivalCloser = s.bodies.some((b, k) => k !== i && dist2(b.x, b.z, it.x, it.z) < d * d * 0.5);
    const cost = Math.max(travel, land) + (rivalCloser ? 1.5 : 0) - (it.kind === 'gold' ? 1.2 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = it;
    }
  }
  if (!best) return seek(me, 0, 0, 1);
  return seek(me, best.x, best.z, 0.05);
}
