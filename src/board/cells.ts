/** Cell-set parsing for islands ("x0,z0:x1,z1" inclusive rectangles or "x,z"). Pure. */
import type { IslandDef } from './types';

export const cellKey = (x: number, z: number) => `${x},${z}`;

export function parseCellList(list: readonly string[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const entry of list ?? []) {
    const [a, b] = entry.split(':');
    const [x0, z0] = a!.split(',').map(Number) as [number, number];
    const [x1, z1] = b ? (b.split(',').map(Number) as [number, number]) : [x0, z0];
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) out.add(cellKey(x, z));
  }
  return out;
}

/** Filled cells of an island (cells minus holes). */
export function islandCells(island: IslandDef): Set<string> {
  const cells = parseCellList(island.cells);
  for (const h of parseCellList(island.holes)) cells.delete(h);
  return cells;
}

export function topY(island: IslandDef): number {
  return island.y ?? 0;
}
