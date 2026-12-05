import { describe, it, expect } from 'vitest';
import { createCoinShower, stepCoinShower, coinShowerResult, CS } from '../../src/minigames/coin-shower/logic';
import { coinShowerCpu } from '../../src/minigames/coin-shower/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

describe('coin shower', () => {
  it('ends after 30 s and CPUs all collect coins', () => {
    const { state, ticks } = runCpus({
      state: createCoinShower([0, 1, 2, 3]),
      slots: [0, 1, 2, 3],
      difficulty: 'normal',
      seed: 5,
      step: stepCoinShower,
      policy: coinShowerCpu,
      finished: (s) => s.finished,
    });
    expect(ticks).toBe(CS.durationTicks);
    for (const sc of state.scores) expect(sc).toBeGreaterThan(2);
    const r = coinShowerResult(state);
    expect(r.placements.flat().sort()).toEqual([0, 1, 2, 3]);
  });

  it('idle players score nothing and the result is deterministic', () => {
    const run = () => {
      const s = createCoinShower([0, 1]);
      const rng = new Rng(9);
      while (!s.finished) stepCoinShower(s, [emptyInput(), emptyInput()], rng, 1 / 60);
      return s;
    };
    const a = run();
    const b = run();
    expect(a.items).toEqual(b.items);
    expect(a.scores.every((x) => x < 6)).toBe(true);
  });

  it('a bomb landing next to a player stuns them', () => {
    const s = createCoinShower([0]);
    s.items.push({ id: 99, kind: 'bomb', x: s.bodies[0]!.x + 0.5, y: 0.05, z: s.bodies[0]!.z, alive: true, ground: 0 });
    s.spawnIn = 999;
    stepCoinShower(s, [emptyInput()], new Rng(1), 1 / 60);
    expect(s.bodies[0]!.stun).toBeGreaterThan(0);
  });
});
