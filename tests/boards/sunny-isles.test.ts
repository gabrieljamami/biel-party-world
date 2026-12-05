import { describe, it, expect } from 'vitest';
import def from '../../src/boards/sunny-isles.json';
import { validateBoard } from '../../src/board/validate';
import type { BoardDef } from '../../src/board/types';
import { makeBoard, loop } from '../helpers';

describe('sunny-isles board', () => {
  it('passes validation', () => {
    const r = validateBoard(def as unknown as BoardDef);
    expect(r.errors).toEqual([]);
  });

  it('the validator reports broken boards', () => {
    const broken = makeBoard([
      { id: 'a', next: ['b', 'zz'] },
      { id: 'b', next: [] },
    ]);
    expect(validateBoard(broken).errors.join('\n')).toMatch(/unknown zz/);
    const b2 = makeBoard(loop(4, { s1: { edgeFlags: { s2: 'nope' } } }));
    b2.props.push({ asset: 'NotAnAsset', pos: [0, 0, 0] });
    b2.spaces.push({ ...b2.spaces[0]!, id: 's0' });
    b2.islands.push({ zone: 'mesa', top: 'grass', height: 2, cells: ['0,5:5,5'] });
    const errs = validateBoard(b2).errors.join('\n');
    expect(errs).toMatch(/Duplicate space id/);
    expect(errs).toMatch(/Unknown prop asset/);
  });

  it('flags structural problems on a valid-edge board', () => {
    const b = makeBoard(loop(4, { s1: { edgeFlags: { s2: 'nope' } } }), { starSpots: ['s2'], links: { p: ['s0', 'q'] as [string, string] }, bridges: [['s0', 'x']] });
    b.islands.push({ zone: 'mesa', top: 'grass', height: 2, cells: ['0,5:5,5'] });
    b.spaces[3]!.cell = [99, 0, 99];
    const errs = validateBoard(b).errors.join('\n');
    expect(errs).toMatch(/junctions/);
    expect(errs).toMatch(/never produced/);
    expect(errs).toMatch(/not passing:star/);
    expect(errs).toMatch(/Link p/);
    expect(errs).toMatch(/Bridge/);
    expect(errs).toMatch(/1-wide strip/);
    expect(errs).toMatch(/no terrain cell/);
  });
});
