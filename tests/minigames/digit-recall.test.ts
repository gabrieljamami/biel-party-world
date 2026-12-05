import { describe, it, expect } from 'vitest';
import { createDigit, stepDigit, digitResult, tileAt, tileCenter, DR } from '../../src/minigames/digit-recall/logic';
import { digitCpu } from '../../src/minigames/digit-recall/cpu';
import { runCpus } from './harness';
import { Rng } from '../../src/core/rng';

describe('digit recall', () => {
  it('tile lookup matches tile centres', () => {
    for (let d = 0; d < 10; d++) {
      const c = tileCenter(d);
      expect(tileAt(c.x, c.z)).toBe(d);
    }
  });

  it('runs 4 rounds; hard CPUs outscore easy ones', () => {
    let hard = 0;
    let easy = 0;
    for (const seed of [1, 2, 3]) {
      const { state } = runCpus({
        state: createDigit([0, 1, 2, 3], new Rng(seed)),
        slots: [0, 1, 2, 3],
        difficulty: ['hard', 'hard', 'easy', 'easy'],
        seed,
        step: stepDigit,
        policy: digitCpu,
        finished: (s) => s.finished,
        maxTicks: 60 * 200,
      });
      expect(state.finished).toBe(true);
      expect(state.round).toBe(DR.lengths.length);
      hard += state.players[0]!.score + state.players[1]!.score;
      easy += state.players[2]!.score + state.players[3]!.score;
      expect(digitResult(state).placements.flat().sort()).toEqual([0, 1, 2, 3]);
    }
    expect(hard).toBeGreaterThan(easy);
  }, 60000);
});
