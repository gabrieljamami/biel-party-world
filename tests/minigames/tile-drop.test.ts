import { describe, it, expect } from 'vitest';
import { createTileDrop, stepTileDrop, tileDropResult, tileAt, tileCenter, floorOfY, floorY, solidAt, TD } from '../../src/minigames/tile-drop/logic';
import { tileDropCpu } from '../../src/minigames/tile-drop/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

const idle = (n: number) => Array.from({ length: n }, emptyInput);
const run = (s: ReturnType<typeof createTileDrop>, ticks: number, inputs = idle(s.slots.length)) => {
  const r = new Rng(1);
  for (let t = 0; t < ticks && !s.finished; t++) stepTileDrop(s, inputs, r, 1 / 60);
};

describe('tile drop', () => {
  it('has 5 floors of separate tiles with gaps too wide to walk over', () => {
    const s = createTileDrop([0, 1, 2, 3]);
    expect(s.floors.length).toBe(5);
    expect(TD.pitch - TD.tile).toBeGreaterThan(1);
    const c = tileCenter(s, 0, 0);
    expect(tileAt(s, 0, c.x, c.z)).toBe(0);
    expect(tileAt(s, 0, c.x + TD.pitch / 2, c.z)).toBe(-1);
  });

  it('a touched tile falls 1 second later, not before', () => {
    const s = createTileDrop([0, 1]);
    const b = s.bodies[0]!;
    const t = tileAt(s, 0, b.x, b.z);
    run(s, 2);
    expect(s.floors[0]![t]!.state).toBe(1);
    run(s, TD.fuseTicks - 10);
    expect(s.floors[0]![t]!.state).toBe(1);
    expect(b.y).toBeCloseTo(0, 5);
    run(s, 12);
    expect(s.floors[0]![t]!.state).toBe(2);
    // untouched tiles stay put
    expect(s.floors[0]!.filter((x) => x.state !== 0).length).toBe(2);
  });

  it('falling through lands on the floor below; you can steer in the air', () => {
    const s = createTileDrop([0, 1]);
    const b = s.bodies[0]!;
    // stand over a gap on floor 0 that has a tile of floor 1 right under it (odd floors are shifted)
    const c = tileCenter(s, 0, 0);
    b.x = c.x + TD.pitch / 2;
    b.z = c.z + TD.pitch / 2;
    expect(solidAt(s, 0, b.x, b.z)).toBe(false);
    expect(solidAt(s, 1, b.x, b.z)).toBe(true);
    run(s, 120);
    expect(b.grounded).toBe(true);
    expect(b.y).toBeCloseTo(floorY(1), 3);
    expect(s.onFloor[0]).toBe(1);
    // air control: from a gap, holding a direction moves you sideways while falling
    const s2 = createTileDrop([0, 1]);
    const b2 = s2.bodies[0]!;
    b2.x = c.x + TD.pitch / 2;
    b2.z = c.z + TD.pitch / 2;
    const inp = idle(2);
    inp[0]!.move.x = 1;
    const x0 = b2.x;
    run(s2, 20, inp);
    expect(b2.grounded).toBe(false);
    expect(b2.x - x0).toBeGreaterThan(1);
  });

  it('falling off the bottom floor is out; the last one standing wins', () => {
    const s = createTileDrop([0, 1]);
    const b = s.bodies[0]!;
    b.y = floorY(TD.floors - 1) - 0.5;
    b.x = 100;
    run(s, 60);
    expect(s.outAt[0]).toBeGreaterThan(0);
    expect(s.finished).toBe(true);
    expect(tileDropResult(s).winners).toEqual([1]);
  });

  it('floorOfY names the floor a body stands on or falls towards', () => {
    expect(floorOfY(0)).toBe(0);
    expect(floorOfY(1.5)).toBe(0);
    expect(floorOfY(-1)).toBe(1);
    expect(floorOfY(floorY(1))).toBe(1);
    expect(floorOfY(floorY(4))).toBe(4);
  });

  it('uses a bigger floor for more than 4 players, everyone on their own tile', () => {
    const s = createTileDrop([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(s.n).toBe(7);
    const tiles = s.bodies.map((b) => tileAt(s, 0, b.x, b.z));
    expect(tiles.every((t) => t >= 0)).toBe(true);
    expect(new Set(tiles).size).toBe(8);
  });

  it('CPU games end with a winner, and harder CPUs last longer', () => {
    let hardWins = 0;
    let lowest = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { state } = runCpus({ state: createTileDrop([0, 1, 2, 3]), slots: [0, 1, 2, 3], difficulty: ['hard', 'hard', 'easy', 'easy'], seed, step: stepTileDrop, policy: tileDropCpu, finished: (s) => s.finished, maxTicks: TD.maxTicks + 1 });
      expect(state.finished).toBe(true);
      const w = tileDropResult(state).winners;
      expect(w.length).toBeGreaterThanOrEqual(1);
      if (w.every((x) => x < 2)) hardWins++;
      lowest = Math.max(lowest, ...state.onFloor);
    }
    expect(hardWins).toBeGreaterThanOrEqual(3);
    // games actually use the lower floors
    expect(lowest).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('team version: the side with survivors wins', () => {
    const s = createTileDrop([0, 1, 2, 3], [[0], [1, 2, 3]]);
    s.outAt = [-1, 100, 120, 130];
    s.finished = true;
    expect(tileDropResult(s, [[0], [1, 2, 3]]).winners).toEqual([0]);
  });
});
