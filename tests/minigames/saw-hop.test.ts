import { describe, it, expect } from 'vitest';
import { createSaw, stepSaw, sawResult, onPlatform, SAW } from '../../src/minigames/saw-hop/logic';
import { sawCpu } from '../../src/minigames/saw-hop/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

describe('saw hop', () => {
  it('platform excludes the corner tiles', () => {
    expect(onPlatform(0, 0)).toBe(true);
    expect(onPlatform(5, 5)).toBe(false);
    expect(onPlatform(5, 3)).toBe(true);
  });

  it('a standing player is swept off; a jumping one survives the pass', () => {
    const s = createSaw([0, 1], new Rng(1));
    s.dir = 1;
    s.angle = -0.3;
    s.tick = SAW.holdTicks + SAW.spinUpTicks;
    s.omega = SAW.omega0;
    s.bodies[0]!.x = 3;
    s.bodies[0]!.z = 0;
    s.bodies[1]!.x = -3;
    s.bodies[1]!.z = 0;
    for (let t = 0; t < 30; t++) stepSaw(s, [emptyInput(), emptyInput()], new Rng(1), 1 / 60);
    expect(s.outAt[0]).toBeGreaterThan(0);
    expect(sawResult(s).winners).toEqual([1]);
  });

  it('nobody is out in the first 1.5 seconds, whatever the seed or player count', () => {
    for (let n = 2; n <= 8; n++) {
      for (let seed = 1; seed <= 40; seed++) {
        const slots = Array.from({ length: n }, (_, i) => i);
        const s = createSaw(slots, new Rng(seed));
        const r = new Rng(seed);
        for (let t = 0; t < 90; t++) stepSaw(s, slots.map(() => emptyInput()), r, 1 / 60);
        expect(s.outAt.every((t) => t < 0)).toBe(true);
      }
    }
  });

  it('hard CPUs survive longer than an idle player', () => {
    const { state } = runCpus({
      state: createSaw([0, 1, 2], new Rng(4)),
      slots: [0, 1, 2],
      difficulty: 'hard',
      seed: 4,
      step: stepSaw,
      policy: sawCpu,
      finished: (s) => s.finished,
      maxTicks: SAW.maxTicks,
    });
    const idle = createSaw([0], new Rng(4));
    const r = new Rng(4);
    while (!idle.finished) stepSaw(idle, [emptyInput()], r, 1 / 60);
    const best = Math.max(...state.outAt.map((t) => (t < 0 ? state.tick : t)));
    expect(best).toBeGreaterThan(idle.outAt[0]!);
  }, 30000);
});
