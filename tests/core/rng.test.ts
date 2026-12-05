import { describe, it, expect } from 'vitest';
import { Rng, hash32, createStreams } from '../../src/core/rng';

describe('rng', () => {
  it('produces a stable sequence per seed (snapshot)', () => {
    const r = new Rng(42);
    const seq = Array.from({ length: 5 }, () => r.next().toFixed(6));
    expect(seq).toMatchInlineSnapshot(`
      [
        "0.601104",
        "0.448291",
        "0.852466",
        "0.669734",
        "0.174814",
      ]
    `);
    expect(hash32('party')).toMatchInlineSnapshot(`1581100439`);
  });

  it('int/pick/shuffle/weighted/normal behave', () => {
    const r = new Rng(7);
    for (let i = 0; i < 200; i++) {
      const v = r.int(2, 5);
      expect(v).toBeGreaterThanOrEqual(2);
      expect(v).toBeLessThanOrEqual(5);
    }
    expect(['a', 'b']).toContain(r.pick(['a', 'b']));
    expect(() => r.pick([])).toThrow();
    const arr = [1, 2, 3, 4, 5];
    const sh = r.shuffle(arr);
    expect(sh.slice().sort()).toEqual(arr);
    expect(arr).toEqual([1, 2, 3, 4, 5]);
    expect(r.weighted([['x', 0], ['y', 1]])).toBe('y');
    const n = Array.from({ length: 500 }, () => r.normal());
    const mean = n.reduce((a, b) => a + b, 0) / n.length;
    expect(Math.abs(mean)).toBeLessThan(0.2);
    expect(r.range(1, 2)).toBeGreaterThanOrEqual(1);
    expect(typeof r.chance(0.5)).toBe('boolean');
  });

  it('state can be saved and restored; forks are deterministic', () => {
    const a = new Rng(9);
    a.next();
    const st = a.getState();
    const v1 = a.next();
    a.setState(st);
    expect(a.next()).toBe(v1);
    expect(new Rng(3).fork('x').next()).toBe(new Rng(3).fork('x').next());
    expect(Rng.fromLabel(1, 'board').next()).not.toBe(Rng.fromLabel(1, 'cpu').next());
  });

  it('streams are independent and cached', () => {
    const s = createStreams(5);
    expect(s.cpu(1)).toBe(s.cpu(1));
    expect(s.minigame(1, 'a').next()).toBe(createStreams(5).minigame(1, 'a').next());
    expect(s.board.next()).not.toBe(s.cosmetic.next());
  });
});
