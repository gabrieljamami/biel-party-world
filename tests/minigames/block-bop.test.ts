import { describe, it, expect } from 'vitest';
import { createBlockBop, stepBlockBop, blockBopResult, cellPos, BB } from '../../src/minigames/block-bop/logic';
import { blockBopCpu } from '../../src/minigames/block-bop/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

describe('block bop', () => {
  it('jumping under a "!" block scores 3; a crate stuns', () => {
    const rng = new Rng(2);
    const s = createBlockBop([0], rng);
    s.blocks.forEach((b) => (b.active = false));
    s.blocks[7] = { kind: 'ex', active: true, cooldown: 0, bump: 0 };
    const p = cellPos(7);
    s.bodies[0]!.x = p.x;
    s.bodies[0]!.z = p.z;
    const jump = emptyInput();
    jump.a.pressed = jump.a.down = true;
    stepBlockBop(s, [jump], rng, 1 / 60);
    for (let i = 0; i < 40; i++) stepBlockBop(s, [emptyInput()], rng, 1 / 60);
    expect(s.scores[0]).toBe(3);
    s.blocks.forEach((b) => (b.active = false));
    s.blocks[7] = { kind: 'crate', active: true, cooldown: 0, bump: 0 };
    for (let i = 0; i < 30; i++) stepBlockBop(s, [emptyInput()], rng, 1 / 60);
    stepBlockBop(s, [jump], rng, 1 / 60);
    for (let i = 0; i < 12; i++) stepBlockBop(s, [emptyInput()], rng, 1 / 60);
    expect(s.bodies[0]!.stun).toBeGreaterThan(0);
  });

  it('CPUs score and the match ends at 30 s', () => {
    const { state, ticks } = runCpus({
      state: createBlockBop([0, 1, 2, 3], new Rng(3)),
      slots: [0, 1, 2, 3],
      difficulty: 'normal',
      seed: 3,
      step: stepBlockBop,
      policy: blockBopCpu,
      finished: (s) => s.finished,
    });
    expect(ticks).toBe(BB.durationTicks);
    expect(state.scores.reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
    expect(blockBopResult(state).placements.flat().sort()).toEqual([0, 1, 2, 3]);
  }, 30000);
});
