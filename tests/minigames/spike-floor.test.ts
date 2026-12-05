import { describe, it, expect } from 'vitest';
import { createSpike, stepSpike, spikeResult, pattern, SF, tileAt, tileCenter } from '../../src/minigames/spike-floor-frenzy/logic';
import { spikeCpu } from '../../src/minigames/spike-floor-frenzy/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

describe('spike floor frenzy', () => {
  it('patterns never cover the whole floor', () => {
    const rng = new Rng(3);
    for (let w = 1; w < 60; w++) {
      const p = pattern(rng, w);
      expect(p.length).toBeGreaterThan(0);
      expect(p.length).toBeLessThan(SF.n * SF.n);
    }
  });

  it('tile lookup matches tile centres', () => {
    for (let i = 0; i < SF.n * SF.n; i++) {
      const c = tileCenter(i);
      expect(tileAt(c.x, c.z)).toBe(i);
    }
  });

  it('a player standing on an active tile is eliminated', () => {
    const s = createSpike([0, 1]);
    const i = tileAt(s.bodies[0]!.x, s.bodies[0]!.z);
    s.tiles[i] = { phase: 2, t: 10 };
    s.nextWave = 9999;
    stepSpike(s, [emptyInput(), emptyInput()], new Rng(1), 1 / 60);
    expect(s.outAt[0]).toBe(1);
    expect(s.finished).toBe(true);
    expect(spikeResult(s).winners).toEqual([1]);
  });

  it('idle players get eliminated; hard CPUs outlast easy ones on average', () => {
    const idle = createSpike([0]);
    const rng = new Rng(2);
    while (!idle.finished) stepSpike(idle, [emptyInput()], rng, 1 / 60);
    expect(idle.outAt[0]).toBeGreaterThan(0);
    let hardWins = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { state } = runCpus({
        state: createSpike([0, 1, 2, 3]),
        slots: [0, 1, 2, 3],
        difficulty: ['hard', 'hard', 'easy', 'easy'],
        seed,
        step: stepSpike,
        policy: spikeCpu,
        finished: (s) => s.finished,
        maxTicks: SF.maxTicks + 10,
      });
      const r = spikeResult(state);
      if (r.winners.some((w) => w < 2)) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(3);
  }, 60000);
});
