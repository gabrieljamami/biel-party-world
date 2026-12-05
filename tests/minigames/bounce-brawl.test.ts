import { describe, it, expect } from 'vitest';
import { createBrawl, stepBrawl, brawlResult, BB2 } from '../../src/minigames/bounce-brawl/logic';
import { brawlCpu } from '../../src/minigames/bounce-brawl/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

describe('bounce brawl', () => {
  it('a punch only lands during its active frames and knocks the rival back', () => {
    const s = createBrawl([0, 1]);
    const r = new Rng(1);
    Object.assign(s.bodies[0]!, { x: 0, z: 0, facing: 0 });
    Object.assign(s.bodies[1]!, { x: 0, z: 1.0 });
    const punch = emptyInput();
    punch.a.pressed = punch.a.down = true;
    stepBrawl(s, [punch, emptyInput()], r, 1 / 60);
    for (let t = 1; t < BB2.activeFrom - 1; t++) stepBrawl(s, [emptyInput(), emptyInput()], r, 1 / 60);
    expect(s.hits[1]).toBe(0);
    for (let t = 0; t < 4; t++) stepBrawl(s, [emptyInput(), emptyInput()], r, 1 / 60);
    expect(s.hits[1]).toBe(1);
    expect(s.bodies[1]!.kz).toBeGreaterThan(5);
  });

  it('a simultaneous trade hits both players', () => {
    const s = createBrawl([0, 1]);
    const r = new Rng(1);
    Object.assign(s.bodies[0]!, { x: 0, z: 0, facing: 0 });
    Object.assign(s.bodies[1]!, { x: 0, z: 1.0, facing: Math.PI });
    const punch = emptyInput();
    punch.a.pressed = punch.a.down = true;
    stepBrawl(s, [punch, punch], r, 1 / 60);
    for (let t = 1; t < BB2.activeFrom + 3; t++) stepBrawl(s, [emptyInput(), emptyInput()], r, 1 / 60);
    expect(s.hits).toEqual([1, 1]);
  });

  it('stepping on a bouncer launches the player', () => {
    const s = createBrawl([0]);
    Object.assign(s.bodies[0]!, { x: BB2.bouncers[0]!.x, z: BB2.bouncers[0]!.z });
    stepBrawl(s, [emptyInput()], new Rng(1), 1 / 60);
    expect(s.bodies[0]!.vy).toBeGreaterThan(10);
  });

  it('CPU duels end with a winner', () => {
    const { state } = runCpus({ state: createBrawl([0, 1]), slots: [0, 1], difficulty: 'normal', seed: 3, step: stepBrawl, policy: brawlCpu, finished: (s) => s.finished, maxTicks: BB2.maxTicks + 1 });
    expect(state.finished).toBe(true);
    expect(brawlResult(state).winners.length).toBeGreaterThanOrEqual(1);
  }, 30000);
});
