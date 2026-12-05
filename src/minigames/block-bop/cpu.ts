/** CPU: go under the highest-value block not claimed by a closer player; jump when under it (TDD §15.5). */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { BB, VALUE, cellPos, type BlockBopState } from './logic';
import { seek, press } from '../kit/common';
import { cpuGrab } from '../kit/grab';

export function blockBopCpu(s: BlockBopState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  return cpuGrab(s.grab, s.bodies, i, bopCpu(s, slot), d, rng, () => true);
}

function bopCpu(s: BlockBopState, slot: number): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me) return emptyInput();
  let best = -1;
  let bestScore = -Infinity;
  s.blocks.forEach((blk, c) => {
    if (!blk.active || blk.kind === 'crate') return;
    const p = cellPos(c);
    const d = Math.hypot(p.x - me.x, p.z - me.z);
    const claimed = s.bodies.some((b, k) => k !== i && Math.hypot(p.x - b.x, p.z - b.z) < d - 0.5);
    const score = VALUE[blk.kind] * 2 - d * 0.6 - (claimed ? 3 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  });
  if (best < 0) return seek(me, 0, 0, 1.5);
  const p = cellPos(best);
  const out = seek(me, p.x, p.z, 0.12);
  if (me.grounded && Math.hypot(p.x - me.x, p.z - me.z) < BB.half * 0.7) press(out);
  return out;
}
