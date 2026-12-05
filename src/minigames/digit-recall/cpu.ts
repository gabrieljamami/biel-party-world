/** CPU: difficulty = probability of remembering each element correctly (TDD §15.5). */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import { hash32, type Rng } from '../../core/rng';
import { tileCenter, DR_WAIT_Z, waitX, type DigitState } from './logic';
import { seek } from '../kit/common';
import { cpuGrab } from '../kit/grab';

const RECALL: Record<Difficulty, number> = { easy: 0.74, normal: 0.87, hard: 0.96 };

/**
 * What this CPU "remembers" for element k. Stateless and rng-free (a hash of the round), so the
 * policy stays deterministic however often it is called on delayed views.
 */
export function recalled(s: DigitState, slot: number, d: Difficulty, k: number): number {
  const digit = s.seq[k]!;
  const h = hash32(`${slot}|${s.round}|${k}|${s.seq.join('')}`);
  if ((h % 10000) / 10000 < RECALL[d]) return digit;
  return (digit + 1 + ((h >>> 14) % 9)) % 10;
}

export function digitCpu(s: DigitState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  return cpuGrab(s.grab, s.bodies, i, recallMove(s, slot, d), d, rng, () => true);
}

function recallMove(s: DigitState, slot: number, d: Difficulty): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  const p = s.players[i];
  if (!me || !p) return emptyInput();
  if (s.phase !== 'input' || p.failed || p.doneAt >= 0) {
    // wait in front of the tiles, spread out
    return seek(me, waitX(i, s.slots.length), DR_WAIT_Z, 0.3);
  }
  const target = recalled(s, slot, d, p.progress);
  const c = tileCenter(target);
  // re-entering the same tile: step off first
  if (target === p.lastReg) return seek(me, c.x, DR_WAIT_Z, 0.2);
  return seek(me, c.x, c.z, 0.25);
}
