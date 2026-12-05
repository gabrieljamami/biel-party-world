import { describe, it, expect } from 'vitest';
import { createCannon, stepCannon, cannonResult, CC } from '../../src/minigames/cannon-crossfire/logic';
import { cannonCpu } from '../../src/minigames/cannon-crossfire/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

describe('cannon crossfire', () => {
  it('a ball landing on a team member eliminates them', () => {
    const s = createCannon([0, 1], 0);
    const target = s.bodies[1]!;
    s.reticles[0] = { x: target.x, z: target.z };
    const fire = emptyInput();
    fire.a.pressed = fire.a.down = true;
    s.cooldowns[0] = 0;
    stepCannon(s, [fire, emptyInput()], new Rng(1), 1 / 60);
    for (let i = 0; i < CC.flight; i++) stepCannon(s, [emptyInput(), emptyInput()], new Rng(1), 1 / 60);
    expect(s.outAt[1]).toBeGreaterThan(0);
    expect(s.soloWon).toBe(true);
    expect(cannonResult(s, [[0], [1]]).winners).toEqual([0]);
  });

  it('the team wins when someone survives the full 30 s', () => {
    const s = createCannon([0, 1, 2, 3], 0);
    const r = new Rng(1);
    const idle = [emptyInput(), emptyInput(), emptyInput(), emptyInput()];
    while (!s.finished) stepCannon(s, idle, r, 1 / 60);
    expect(s.tick).toBe(CC.durationTicks);
    expect(cannonResult(s, [[0], [1, 2, 3]]).winners).toEqual([1, 2, 3]);
  });

  it('fires at 80% of the old rate (one shot per 38 ticks)', () => {
    const s = createCannon([0, 1], 0);
    s.cooldowns[0] = 0;
    const fire = emptyInput();
    fire.a.pressed = fire.a.down = true;
    let shots = 0;
    for (let t = 0; t < 38 * 5; t++) {
      stepCannon(s, [fire, emptyInput()], new Rng(1), 1 / 60);
      shots += s.events.filter((e) => e.kind === 'fire').length;
      s.events.length = 0;
    }
    expect(shots).toBe(5);
  });

  it('several gunners each get a reticle and a cannon; the field grows for many runners', () => {
    const s = createCannon([0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2]);
    expect(s.reticles.length).toBe(3);
    expect(s.field.cannonX.length).toBe(3);
    expect(s.field.halfX).toBeGreaterThan(CC.halfX);
    const fire = emptyInput();
    fire.a.pressed = fire.a.down = true;
    s.cooldowns = [0, 0, 0];
    const inputs = [fire, fire, fire, ...Array.from({ length: 5 }, emptyInput)];
    stepCannon(s, inputs, new Rng(1), 1 / 60);
    expect(s.balls.map((b) => b.from)).toEqual([0, 1, 2]);
  });

  it('CPU solo and CPU team both win sometimes', () => {
    let solo = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { state } = runCpus({
        state: createCannon([0, 1, 2, 3], 0),
        slots: [0, 1, 2, 3],
        difficulty: 'hard',
        seed,
        step: stepCannon,
        policy: cannonCpu,
        finished: (s) => s.finished,
      });
      if (state.soloWon) solo++;
    }
    expect(solo).toBeGreaterThan(0);
    expect(solo).toBeLessThan(10);
  }, 60000);
});
