import { describe, it, expect } from 'vitest';
import { createBridge, stepBridge, bridgeResult, edgeX, BR } from '../../src/minigames/bridge-builders/logic';
import { bridgeCpu } from '../../src/minigames/bridge-builders/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

const A = () => {
  const i = emptyInput();
  i.a.pressed = i.a.down = true;
  return i;
};
const idle = () => [emptyInput(), emptyInput(), emptyInput(), emptyInput()];

describe('bridge builders', () => {
  it('pick up, pass and place a plank', () => {
    const s = createBridge([0, 1, 2, 3], [[0, 1], [2, 3]]);
    const r = new Rng(1);
    s.bodies[0]!.x = -9;
    let inp = idle();
    inp[0] = A();
    stepBridge(s, inp, r, 1 / 60);
    expect(s.carrying[0]).toBe(true);
    s.bodies[1]!.x = s.bodies[0]!.x + 0.8;
    s.bodies[1]!.z = s.bodies[0]!.z;
    stepBridge(s, inp, r, 1 / 60);
    expect(s.carrying[1]).toBe(true);
    s.bodies[1]!.x = edgeX(0) - 0.5;
    s.bodies[1]!.z = -2.6;
    inp = idle();
    inp[1] = A();
    stepBridge(s, inp, r, 1 / 60);
    expect(s.built[0]).toBe(1);
    expect(s.carrying[1]).toBe(false);
  });

  it('the unfinished edge blocks walking into the gap', () => {
    const s = createBridge([0, 1], [[0], [1]]);
    const r = new Rng(1);
    const right = emptyInput();
    right.move.x = 1;
    for (let t = 0; t < 200; t++) stepBridge(s, [right, emptyInput()], r, 1 / 60);
    expect(s.bodies[0]!.x).toBeLessThanOrEqual(edgeX(0));
    expect(s.respawn[0]).toBe(0);
  });

  it('CPU teams finish the bridge and the first one across wins', () => {
    const { state } = runCpus({
      state: createBridge([0, 1, 2, 3], [[0, 1], [2, 3]]),
      slots: [0, 1, 2, 3],
      difficulty: ['hard', 'hard', 'easy', 'easy'],
      seed: 2,
      step: stepBridge,
      policy: bridgeCpu,
      finished: (s) => s.finished,
      maxTicks: BR.maxTicks,
    });
    expect(state.built[0]).toBe(BR.slots);
    expect(state.winner).toBe(0);
    expect(bridgeResult(state, [[0, 1], [2, 3]]).winners).toEqual([0, 1]);
  }, 60000);
});
