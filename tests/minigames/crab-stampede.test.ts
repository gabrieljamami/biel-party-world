import { describe, it, expect } from 'vitest';
import { createCrab, stepCrab, crabResult, laneZ, CS2 } from '../../src/minigames/crab-stampede/logic';
import { crabCpu } from '../../src/minigames/crab-stampede/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

describe('crab stampede', () => {
  it('a crab eliminates a standing player; jumping clears it', () => {
    const s = createCrab([0, 1]);
    s.nextWave = 1e9;
    s.bodies[0]!.x = 0;
    s.bodies[0]!.z = laneZ(1);
    s.bodies[1]!.x = 0;
    s.bodies[1]!.z = laneZ(3);
    s.crabs.push({ lane: 1, x: -3, dir: 1, speed: 6 }, { lane: 3, x: -3, dir: 1, speed: 6 });
    const r = new Rng(1);
    for (let t = 0; t < 60; t++) {
      const jump = emptyInput();
      if (t === 14) jump.a.pressed = jump.a.down = true;
      stepCrab(s, [emptyInput(), jump], r, 1 / 60);
    }
    expect(s.outAt[0]).toBeGreaterThan(0);
    expect(s.outAt[1]).toBe(-1);
  });

  it('team with more survivors wins; ties go to total survival time', () => {
    const s = createCrab([0, 1, 2, 3]);
    s.tick = CS2.durationTicks;
    s.outAt = [-1, 900, 400, 500];
    expect(crabResult(s, [[0, 1], [2, 3]]).winners).toEqual([0, 1]);
    s.outAt = [-1, 300, -1, 500];
    expect(crabResult(s, [[0, 1], [2, 3]]).winners).toEqual([2, 3]);
  });

  it('hard CPUs outlast easy CPUs', () => {
    const { state } = runCpus({ state: createCrab([0, 1, 2, 3]), slots: [0, 1, 2, 3], difficulty: ['hard', 'hard', 'easy', 'easy'], seed: 5, step: stepCrab, policy: crabCpu, finished: (s) => s.finished });
    const life = (i: number) => (state.outAt[i]! < 0 ? state.tick : state.outAt[i]!);
    expect(life(0) + life(1)).toBeGreaterThan(life(2) + life(3));
  }, 60000);
});
