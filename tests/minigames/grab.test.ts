import { describe, it, expect } from 'vitest';
import { makeGrab, grabUpdate, grabMove, grabPin, isHeld, rivals, GRAB } from '../../src/minigames/kit/grab';
import { makeBody } from '../../src/minigames/kit/physics';
import { emptyInput, type PlayerInput } from '../../src/core/input-types';

const dt = 1 / 60;
const btn = (k: 'a' | 'c'): PlayerInput => {
  const i = emptyInput();
  i[k].pressed = i[k].down = true;
  return i;
};

describe('grab', () => {
  it('C grabs a rival in reach; the held player cannot move and is carried in front', () => {
    const g = makeGrab(2);
    const bodies = [makeBody(0, 0), makeBody(0, 1)];
    grabUpdate(g, bodies, [btn('c'), emptyInput()], dt, () => true, () => true);
    expect(isHeld(g, 1)).toBe(true);
    const run = emptyInput();
    run.move.x = 1;
    expect(grabMove(g, 1, run)).toMatchObject({ x: 0, z: 0, jump: false });
    expect(grabMove(g, 0, run).speedK).toBe(GRAB.holderSpeed);
    bodies[0]!.x = 3;
    grabPin(g, bodies);
    expect(bodies[1]!.x).toBeCloseTo(3 + Math.sin(bodies[0]!.facing) * GRAB.carry);
  });

  it('out of reach or a teammate: no grab', () => {
    const g = makeGrab(3);
    const bodies = [makeBody(0, 0), makeBody(0, 4), makeBody(0.8, 0)];
    const can = rivals([0, 1, 0]);
    grabUpdate(g, bodies, [btn('c'), emptyInput(), emptyInput()], dt, can, () => true);
    expect(g.holding[0]).toBe(-1);
  });

  it('the hold ends by itself, sooner when the held player mashes, and gives immunity', () => {
    const hold = (mash: boolean) => {
      const g = makeGrab(2);
      const bodies = [makeBody(0, 0), makeBody(0, 1)];
      grabUpdate(g, bodies, [btn('c'), emptyInput()], dt, () => true, () => true);
      let t = 0;
      while (isHeld(g, 1) && t < 600) {
        grabUpdate(g, bodies, [emptyInput(), mash && t % 4 === 0 ? btn('a') : emptyInput()], dt, () => true, () => true);
        t++;
      }
      expect(g.immune[1]).toBeGreaterThan(0);
      return t;
    };
    const idle = hold(false);
    expect(idle).toBeCloseTo(GRAB.holdSec * 60, -1);
    expect(hold(true)).toBeLessThan(idle * 0.7);
  });

  it('pressing C again throws the held player', () => {
    const g = makeGrab(2);
    const bodies = [makeBody(0, 0), makeBody(0, 1)];
    grabUpdate(g, bodies, [btn('c'), emptyInput()], dt, () => true, () => true);
    grabUpdate(g, bodies, [btn('c'), emptyInput()], dt, () => true, () => true);
    expect(isHeld(g, 1)).toBe(false);
    expect(bodies[1]!.kz).toBeGreaterThan(5);
    expect(g.events.map((e) => e.kind)).toEqual(['grab', 'release']);
  });
});
