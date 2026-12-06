/**
 * CPU: difficulty = how many tiles it remembers correctly (fewer in later rounds, which show the fruit
 * for less time). Once the fruit is shown it runs to the nearest tile it believes holds it, avoiding
 * crowded ones, and stays there. Stateless and rng-free memory (a hash), so delayed views agree.
 */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import { hash32, type Rng } from '../../core/rng';
import { seek } from '../kit/common';
import { cpuGrab } from '../kit/grab';
import { kindsFor, tileAt, tileCenter, type FruitState } from './logic';

const RECALL: Record<Difficulty, number> = { easy: 0.55, normal: 0.72, hard: 0.88 };
/** each later round costs this much recall (less time to memorise) */
const ROUND_LOSS = 0.08;

/** The fruit this CPU remembers on tile i this round. */
export function remembered(s: FruitState, slot: number, d: Difficulty, i: number): number {
  const h = hash32(`${slot}|${s.round}|${i}|${s.layout.join('')}`);
  if ((h % 10000) / 10000 < RECALL[d] - ROUND_LOSS * s.round) return s.layout[i]!;
  const kinds = kindsFor(s.n);
  return (s.layout[i]! + 1 + ((h >>> 14) % (kinds - 1))) % kinds;
}

export function fruitCpu(s: FruitState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.outAt[i]! >= 0) return emptyInput();
  let out: PlayerInput;
  if (s.phase === 'show' || s.phase === 'hide' || s.phase === 'restore') {
    // drift towards the middle (closest to everything), spread out a little
    const a = (i / s.slots.length) * Math.PI * 2;
    out = seek(me, Math.cos(a) * 1.5, Math.sin(a) * 1.5, 0.6);
  } else {
    // pick / reveal / drop: the nearest tile we think has the fruit, away from crowds
    let best = -1;
    let bestScore = Infinity;
    for (let t = 0; t < s.layout.length; t++) {
      if (remembered(s, slot, d, t) !== s.target) continue;
      const c = tileCenter(s, t);
      const crowd = s.bodies.filter((b, j) => j !== i && s.outAt[j]! < 0 && tileAt(s, b.x, b.z) === t).length;
      const sc = Math.hypot(c.x - me.x, c.z - me.z) + crowd * 2.5;
      if (sc < bestScore) {
        bestScore = sc;
        best = t;
      }
    }
    // remembered nothing: stay on the tile we're on
    if (best < 0) best = Math.max(0, tileAt(s, me.x, me.z));
    const c = tileCenter(s, best);
    out = seek(me, c.x, c.z, 0.25);
  }
  return cpuGrab(s.grab, s.bodies, i, out, d, rng, () => true, (j) => s.outAt[j]! < 0);
}
