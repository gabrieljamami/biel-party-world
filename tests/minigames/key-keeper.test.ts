import { describe, it, expect } from 'vitest';
import { createKey, stepKey, keyResult, keepersWon, KK } from '../../src/minigames/key-keeper/logic';
import { keyCpu } from '../../src/minigames/key-keeper/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';
import { PHYS } from '../../src/minigames/kit/physics';

const idle = (n: number) => Array.from({ length: n }, emptyInput);

describe('key keeper', () => {
  it('touching the holder tags them and the trio wins', () => {
    const s = createKey([0, 1, 2, 3], 0);
    s.tick = KK.graceTicks + 1;
    s.bodies[1]!.x = s.bodies[0]!.x + 0.6;
    s.bodies[1]!.y = s.bodies[0]!.y;
    s.bodies[1]!.z = s.bodies[0]!.z;
    stepKey(s, idle(4), new Rng(1), 1 / 60);
    expect(s.taggedBy[0]).toBe(1);
    expect(s.finished).toBe(true);
    expect(keyResult(s, [[0], [1, 2, 3]]).winners).toEqual([1, 2, 3]);
  });

  it('an untouched holder wins when the time runs out', () => {
    const s = createKey([0, 1], 0);
    const r = new Rng(1);
    while (!s.finished) stepKey(s, idle(2), r, 1 / 60);
    expect(s.tick).toBe(KK.durationTicks);
    expect(keyResult(s, [[0], [1]]).winners).toEqual([0]);
  });

  it('with several keepers the chasers must tag all of them', () => {
    const s = createKey([0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2]);
    s.tick = KK.graceTicks + 1;
    s.bodies[3]!.x = s.bodies[0]!.x + 0.6;
    s.bodies[3]!.y = s.bodies[0]!.y;
    s.bodies[3]!.z = s.bodies[0]!.z;
    stepKey(s, idle(8), new Rng(1), 1 / 60);
    expect(s.taggedBy[0]).toBe(3);
    expect(s.finished).toBe(false);
    expect(keepersWon(s)).toBe(true);
    s.taggedBy[1] = 4;
    s.taggedBy[2] = 5;
    stepKey(s, idle(8), new Rng(1), 1 / 60);
    expect(s.finished).toBe(true);
    expect(keyResult(s, [[0, 1, 2], [3, 4, 5, 6, 7]]).winners).toEqual([3, 4, 5, 6, 7]);
  });

  it('keepers run 35% faster', () => {
    expect(KK.soloSpeed / 6).toBeCloseTo(1.35);
  });

  it('the field is wide, and every crate and bridge can be climbed with one jump', () => {
    expect(KK.halfX).toBeGreaterThan(KK.halfZ * 1.5);
    expect(KK.obstacles.filter((o) => o.kind === 'bridge').length).toBe(2);
    // jump apex = v² / 2g
    const apex = PHYS.jump ** 2 / (2 * -PHYS.gravity);
    for (const o of KK.obstacles) expect(o.top).toBeLessThan(apex - 0.1);
  });

  it('a player can jump onto a bridge and stand on it', () => {
    const s = createKey([0, 1], 0);
    const b = s.bodies[1]!;
    b.x = -2.6;
    b.z = KK.bridgeZ[0] - KK.bridgeHalfZ - 0.9;
    b.y = 0;
    s.tick = KK.durationTicks - 200;
    const r = new Rng(1);
    const inp = idle(2);
    inp[1]!.move.y = -1; // screen down = +z, towards the bridge
    inp[1]!.a.pressed = true;
    stepKey(s, inp, r, 1 / 60);
    inp[1]!.a.pressed = false;
    for (let t = 0; t < 20; t++) stepKey(s, inp, r, 1 / 60);
    inp[1]!.move.y = 0;
    for (let t = 0; t < 40; t++) stepKey(s, inp, r, 1 / 60);
    expect(b.y).toBeCloseTo(KK.bridgeTop, 2);
    expect(b.grounded).toBe(true);
  });

  it('normal CPUs: both sides win some games', () => {
    let solo = 0;
    let games = 0;
    for (const [slots, keep] of [[[0, 1, 2, 3], [0]], [[0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2]]] as const) {
      for (let seed = 1; seed <= 8; seed++) {
        const { state } = runCpus({ state: createKey([...slots], [...keep]), slots: [...slots], difficulty: 'normal', seed, step: stepKey, policy: keyCpu, finished: (s) => s.finished });
        if (keepersWon(state)) solo++;
        games++;
      }
    }
    expect(solo).toBeGreaterThan(0);
    expect(solo).toBeLessThan(games);
  }, 120000);
});
