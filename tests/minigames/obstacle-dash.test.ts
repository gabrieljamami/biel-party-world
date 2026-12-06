import { describe, it, expect } from 'vitest';
import { createDash, stepDash, dashResult, courseBoxes, dOf, doorGap, floorAt, inPit, wallGaps, OD, type DashState } from '../../src/minigames/obstacle-dash/logic';
import { dashCpu } from '../../src/minigames/obstacle-dash/cpu';
import { runCpus } from './harness';
import { emptyInput } from '../../src/core/input-types';
import { Rng } from '../../src/core/rng';
import type { Difficulty } from '../../src/board/types';

const run = (s: DashState, ticks: number, inp = (_i: number) => emptyInput()) => {
  const r = new Rng(1);
  for (let t = 0; t < ticks && !s.finished; t++) stepDash(s, s.slots.map((_, i) => inp(i)), r, 1 / 60);
};
const forward = () => {
  const i = emptyInput();
  i.move.y = 1;
  return i;
};

describe('obstacle dash', () => {
  it('course shape: pit under the logs with a ramp out, slope up to the finish', () => {
    expect(floorAt(OD.logsFrom + 1)).toBe(OD.pitY);
    expect(floorAt(OD.logsTo - 0.01)).toBeCloseTo(0, 1);
    expect(floorAt(OD.slopeFrom)).toBe(0);
    expect(floorAt(OD.slopeTo)).toBe(OD.slopeTop);
    expect(floorAt(OD.finish)).toBe(OD.slopeTop);
  });

  it('falling off the logs drops you in the slime, and you can wade out up the ramp', () => {
    const s = createDash([0]);
    const b = s.bodies[0]!;
    // between two logs
    const [l0, l1] = s.course.logs;
    b.x = (l0!.x + l1!.x) / 2;
    b.z = -(OD.logsFrom + 1);
    run(s, 30);
    expect(inPit(b)).toBe(true);
    run(s, 60 * 12, forward);
    expect(dOf(b)).toBeGreaterThan(OD.logsTo + 1);
    expect(b.y).toBeCloseTo(0, 3);
  });

  it('standing on a log carries you sideways', () => {
    const s = createDash([0]);
    const b = s.bodies[0]!;
    const log = s.course.logs[0]!;
    b.x = log.x;
    b.z = -(OD.logsFrom + 4);
    run(s, 20);
    expect(b.y).toBeCloseTo(0, 3);
    expect(Math.sign(b.x - log.x)).toBe(Math.sign(log.drift));
  });

  it('sliding walls always leave a gap; the doors open and close', () => {
    const s = createDash([0, 1, 2, 3]);
    for (let t = 0; t < 600; t += 7) {
      for (const w of s.course.walls) {
        const total = wallGaps(s.course, w, t).reduce((a, [, g]) => a + g, 0);
        expect(total).toBeCloseTo(OD.wallGap * 2, 5);
      }
    }
    const gaps = Array.from({ length: 300 }, (_, t) => doorGap(t));
    expect(Math.max(...gaps)).toBe(OD.doorOpen);
    expect(Math.min(...gaps)).toBe(0);
    expect(courseBoxes(s.course, 0).length).toBeGreaterThan(8);
  });

  it('balls roll down the slope and knock players back', () => {
    const s = createDash([0]);
    const b = s.bodies[0]!;
    b.x = 0;
    b.z = -(OD.slopeFrom + 10);
    b.y = floorAt(OD.slopeFrom + 10)!;
    s.balls = [{ x: 0, d: OD.slopeFrom + 13, r: 1.1 }];
    s.nextBall = 1e9;
    const d0 = dOf(b);
    run(s, 40);
    expect(dOf(b)).toBeLessThan(d0 - 1);
  });

  it('first across the line wins; CPU races finish, hard CPUs beat easy ones', () => {
    let hard = 0;
    let easy = 0;
    for (const seed of [1, 2, 3, 4]) {
      const diffs: Difficulty[] = ['hard', 'hard', 'easy', 'easy'];
      const { state } = runCpus({ state: createDash([0, 1, 2, 3]), slots: [0, 1, 2, 3], difficulty: diffs, seed, step: stepDash, policy: dashCpu, finished: (s) => s.finished, maxTicks: OD.maxTicks + 1 });
      expect(state.finished).toBe(true);
      expect(state.finishAt.some((t) => t >= 0)).toBe(true);
      const res = dashResult(state);
      const first = state.finishAt.indexOf(Math.min(...state.finishAt.filter((t) => t >= 0)));
      expect(res.winners).toContain(first);
      const t = (i: number) => (state.finishAt[i]! >= 0 ? state.finishAt[i]! : OD.maxTicks);
      hard += t(0) + t(1);
      easy += t(2) + t(3);
    }
    expect(hard).toBeLessThan(easy);
  }, 60000);
});
