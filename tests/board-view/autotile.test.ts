import { describe, it, expect } from 'vitest';
import { shapeFor, autotileIsland, exposure } from '../../src/board-view/Autotile';
import { MANIFEST } from '../../src/assets/manifest.gen';
import def from '../../src/boards/sunny-isles.json';
import { autotile } from '../../src/board-view/Autotile';
import type { IslandDef } from '../../src/board/types';

const e = (s: string) => ({ N: s.includes('N'), E: s.includes('E'), S: s.includes('S'), W: s.includes('W') });

describe('autotile mask → piece table', () => {
  it('maps every exposure mask', () => {
    expect(shapeFor(e(''))).toEqual({ kind: 'center' });
    expect(shapeFor(e('S'))).toEqual({ kind: 'side', rot: 0 });
    expect(shapeFor(e('E'))).toEqual({ kind: 'side', rot: 90 });
    expect(shapeFor(e('N'))).toEqual({ kind: 'side', rot: 180 });
    expect(shapeFor(e('W'))).toEqual({ kind: 'side', rot: 270 });
    expect(shapeFor(e('WS'))).toEqual({ kind: 'corner', rot: 0 });
    expect(shapeFor(e('SE'))).toEqual({ kind: 'corner', rot: 90 });
    expect(shapeFor(e('EN'))).toEqual({ kind: 'corner', rot: 180 });
    expect(shapeFor(e('NW'))).toEqual({ kind: 'corner', rot: 270 });
    expect(shapeFor(e('NS'))).toEqual({ kind: 'strip', rot: 0 });
    expect(shapeFor(e('EW'))).toEqual({ kind: 'strip', rot: 90 });
    expect(shapeFor(e('NSW'))).toEqual({ kind: 'end', rot: 0 });
    expect(shapeFor(e('NES'))).toEqual({ kind: 'end', rot: 180 });
    expect(shapeFor(e('ESW'))).toEqual({ kind: 'end', rot: 90 });
    expect(shapeFor(e('NEW'))).toEqual({ kind: 'end', rot: 270 });
    expect(shapeFor(e('NESW'))).toEqual({ kind: 'single' });
  });

  it('computes exposure from neighbours', () => {
    const cells = new Set(['0,0', '1,0']);
    expect(exposure(cells, 0, 0)).toEqual({ N: true, E: false, S: true, W: true });
  });

  it('tall islands get top/middle/bottom layers and skip hidden middles', () => {
    const isl: IslandDef = { zone: 'meadow', top: 'grass', height: 3, cells: ['0,0:2,2'], dirtTop: ['1,1'] };
    const pieces = autotileIsland(isl);
    const top = pieces.filter((p) => p.layer === 'top');
    expect(top.length).toBe(9);
    expect(top.find((p) => p.cell[0] === 1 && p.cell[2] === 1)!.asset).toBe('Cube_Dirt_Center_Tall');
    expect(pieces.filter((p) => p.layer === 'middle').length).toBe(8);
    expect(pieces.filter((p) => p.layer === 'bottom').length).toBe(9);
    expect(() => autotileIsland({ zone: 'meadow', top: 'grass', height: 2, cells: ['0,0:3,0'] })).toThrow();
  });

  it('single-height strips use 1x1 pieces', () => {
    const pieces = autotileIsland({ zone: 'sky', top: 'grass', height: 1, cells: ['0,0:2,0'] });
    expect(pieces.map((p) => p.asset)).toEqual(['Cube_Grass_1x1End', 'Cube_Grass_1x1Center', 'Cube_Grass_1x1End']);
    expect(pieces.map((p) => p.rotY)).toEqual([0, 0, 180]);
  });

  it('every piece on the real board exists in the manifest', () => {
    for (const p of autotile((def as unknown as { islands: IslandDef[] }).islands)) expect(MANIFEST).toHaveProperty(p.asset);
  });
});
