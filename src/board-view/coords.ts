import * as THREE from 'three';
import type { BoardDef, SpaceDef } from '../board/types';
import { islandCells, topY } from '../board/cells';

/** World position of the top surface of a terrain cell (TDD §8.2). */
export function cellTop(cell: readonly number[], out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(cell[0]! * 2, cell[1]! * 2 + 1, cell[2]! * 2);
}

/** Surface heights per (x,z) cell, for landmark placement and ground checks. */
export function terrainHeights(def: BoardDef): Map<string, number> {
  const m = new Map<string, number>();
  for (const isl of def.islands) for (const c of islandCells(isl)) m.set(c, topY(isl) * 2 + 1);
  for (const t of def.terrain ?? []) m.set(`${t.cell[0]},${t.cell[2]}`, t.cell[1] * 2 + 1);
  return m;
}

/** Ground height at a world point (null over the void). */
export function groundAt(heights: Map<string, number>, x: number, z: number): number | null {
  const cx = Math.round(x / 2);
  const cz = Math.round(z / 2);
  return heights.get(`${cx},${cz}`) ?? null;
}

export class SpaceLookup {
  readonly pos = new Map<string, THREE.Vector3>();
  constructor(readonly def: BoardDef) {
    for (const s of def.spaces) this.pos.set(s.id, cellTop(s.cell).add(new THREE.Vector3(0, 0.07, 0)));
  }
  get(id: string): THREE.Vector3 {
    const p = this.pos.get(id);
    if (!p) throw new Error(`no space ${id}`);
    return p;
  }
  space(id: string): SpaceDef {
    return this.def.spaces.find((s) => s.id === id)!;
  }
  /** Unit direction of travel at a space (towards its first next). */
  dir(id: string, out = new THREE.Vector3()): THREE.Vector3 {
    const s = this.space(id);
    const a = this.get(id);
    const b = this.get(s.next[0]!);
    out.subVectors(b, a);
    out.y = 0;
    return out.lengthSq() > 0 ? out.normalize() : out.set(0, 0, -1);
  }
}
