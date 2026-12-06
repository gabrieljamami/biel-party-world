import { describe, it, expect } from 'vitest';
import { createFruit, stepFruit, fruitResult, tileAt, tileCenter, isSafe, FM, type FruitState } from '../../src/minigames/fruit-match/logic';
import { fruitCpu } from '../../src/minigames/fruit-match/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';

const idle = (n: number) => Array.from({ length: n }, emptyInput);
const until = (s: FruitState, phase: FruitState['phase'], r = new Rng(1)) => {
  for (let t = 0; t < 5000 && s.phase !== phase && !s.finished; t++) stepFruit(s, idle(s.slots.length), r, 1 / 60);
};

describe('fruit match', () => {
  it('tile lookup matches tile centres; bigger grid for more players', () => {
    const s = createFruit([0, 1, 2, 3], new Rng(1));
    expect(s.n).toBe(5);
    for (let i = 0; i < s.n * s.n; i++) {
      const c = tileCenter(s, i);
      expect(tileAt(s, c.x, c.z)).toBe(i);
    }
    expect(createFruit([0, 1, 2, 3, 4, 5, 6, 7], new Rng(1)).n).toBe(6);
  });

  it('each round has fewer safe tiles and less time to memorise', () => {
    const s = createFruit([0, 1, 2, 3], new Rng(3));
    const safe: number[] = [];
    const show: number[] = [];
    for (let r = 0; r < FM.rounds; r++) {
      until(s, 'show');
      expect(s.round).toBe(r);
      show.push(s.timer);
      safe.push(s.layout.filter((_, i) => isSafe(s, i)).length);
      // put everyone on a safe tile so the game goes on
      until(s, 'drop');
      const tiles = s.layout.map((_, i) => i).filter((i) => isSafe(s, i));
      s.bodies.forEach((b, k) => {
        const c = tileCenter(s, tiles[k % tiles.length]!);
        b.x = c.x;
        b.z = c.z;
      });
      until(s, 'restore');
    }
    expect(safe).toEqual([4, 3, 2]);
    expect(show[0]).toBeGreaterThan(show[1]!);
    expect(show[1]).toBeGreaterThan(show[2]!);
    expect(show[0]! / 60).toBeGreaterThanOrEqual(9);
  });

  it('when time is up, players on a wrong tile fall into the slime; the right tile holds', () => {
    const s = createFruit([0, 1], new Rng(5));
    until(s, 'pick');
    const good = s.layout.findIndex((_, i) => isSafe(s, i));
    const bad = s.layout.findIndex((_, i) => !isSafe(s, i));
    const g = tileCenter(s, good);
    const b = tileCenter(s, bad);
    Object.assign(s.bodies[0]!, { x: g.x, z: g.z });
    Object.assign(s.bodies[1]!, { x: b.x, z: b.z });
    until(s, 'drop');
    // the floor is still there until the drop
    expect(s.outAt).toEqual([-1, -1]);
    const r = new Rng(1);
    for (let t = 0; t < 90; t++) stepFruit(s, idle(2), r, 1 / 60);
    expect(s.outAt[0]).toBe(-1);
    expect(s.outAt[1]).toBeGreaterThan(0);
    expect(s.bodies[0]!.y).toBeCloseTo(0, 5);
    expect(fruitResult(s).winners).toEqual([0]);
  });

  it('the game ends after 3 rounds; hard CPUs outlast easy ones', () => {
    let hard = 0;
    let easy = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { state } = runCpus({
        state: createFruit([0, 1, 2, 3], new Rng(seed)),
        slots: [0, 1, 2, 3],
        difficulty: ['hard', 'hard', 'easy', 'easy'],
        seed,
        step: stepFruit,
        policy: fruitCpu,
        finished: (s) => s.finished,
        maxTicks: 60 * 120,
      });
      expect(state.finished).toBe(true);
      expect(state.round).toBeLessThan(FM.rounds);
      const last = (i: number) => (state.outAt[i]! < 0 ? state.tick + 1 : state.outAt[i]!);
      hard += last(0) + last(1);
      easy += last(2) + last(3);
      expect(fruitResult(state).placements.flat().sort()).toEqual([0, 1, 2, 3]);
    }
    expect(hard).toBeGreaterThan(easy);
  }, 60000);
});
