/**
 * Terrain auto-tiling (TDD §8.3, D7). Pure function: island cell sets → tile pieces + rotations.
 * Exposure directions: N = −Z, E = +X, S = +Z, W = −X.
 * Rotation convention: rotation.y = θ maps +Z → +X at θ = +90°.
 */
import type { IslandDef, ZoneId } from '../board/types';
import { cellKey, islandCells, parseCellList, topY } from '../board/cells';

export type Dir = 'N' | 'E' | 'S' | 'W';
export interface Exposure {
  N: boolean;
  E: boolean;
  S: boolean;
  W: boolean;
}

export interface TilePiece {
  asset: string;
  /** cell coordinates; world centre = (2x, 2y, 2z) */
  cell: [number, number, number];
  rotY: number; // degrees
  zone: ZoneId;
  /** checkerboard tint variant for grass tops */
  alt: boolean;
  layer: 'top' | 'middle' | 'bottom';
}

const SIDE_ROT: Record<Dir, number> = { S: 0, E: 90, N: 180, W: 270 };
/** base corner exposure {W,S}; key = sorted pair */
const CORNER_ROT: Record<string, number> = { SW: 0, ES: 90, EN: 180, NW: 270 };
/** 1x1End: base closed side E */
const END_ROT: Record<Dir, number> = { E: 0, N: 90, W: 180, S: 270 };

export function exposure(cells: Set<string>, x: number, z: number): Exposure {
  return {
    N: !cells.has(cellKey(x, z - 1)),
    E: !cells.has(cellKey(x + 1, z)),
    S: !cells.has(cellKey(x, z + 1)),
    W: !cells.has(cellKey(x - 1, z)),
  };
}

export type Shape =
  | { kind: 'center' }
  | { kind: 'side'; rot: number }
  | { kind: 'corner'; rot: number }
  | { kind: 'strip'; rot: number }
  | { kind: 'end'; rot: number }
  | { kind: 'single' };

/** Exposure mask → shape and rotation (the table in TDD §8.3). */
export function shapeFor(e: Exposure): Shape {
  const dirs = (['N', 'E', 'S', 'W'] as Dir[]).filter((d) => e[d]);
  switch (dirs.length) {
    case 0:
      return { kind: 'center' };
    case 1:
      return { kind: 'side', rot: SIDE_ROT[dirs[0]!] };
    case 2: {
      const key = dirs.slice().sort().join('');
      if (key === 'NS') return { kind: 'strip', rot: 0 };
      if (key === 'EW') return { kind: 'strip', rot: 90 };
      return { kind: 'corner', rot: CORNER_ROT[key]! };
    }
    case 3: {
      const closed = (['N', 'E', 'S', 'W'] as Dir[]).find((d) => !e[d])!;
      return { kind: 'end', rot: END_ROT[closed] };
    }
    default:
      return { kind: 'single' };
  }
}

function singleHeightAsset(shape: Shape, dirt: boolean): string {
  const m = dirt ? 'Dirt' : 'Grass';
  switch (shape.kind) {
    case 'center':
      return `Cube_${m}_Center`;
    case 'side':
      return `Cube_${m}_Side`;
    case 'corner':
      return `Cube_${m}_Corner`;
    case 'strip':
      return `Cube_${m}_1x1Center`;
    case 'end':
      return `Cube_${m}_1x1End`;
    case 'single':
      return `Cube_${m}_Single`;
  }
}

function tallAsset(shape: Shape, layer: 'top' | 'middle' | 'bottom', dirt: boolean): string | null {
  if (shape.kind !== 'center' && shape.kind !== 'side' && shape.kind !== 'corner') {
    throw new Error(`Tall islands cannot have 1-wide strips (${shape.kind})`);
  }
  const part = shape.kind === 'center' ? 'Center' : shape.kind === 'side' ? 'Side' : 'Corner';
  if (layer === 'top') return `Cube_${dirt ? 'Dirt' : 'Grass'}_${part}_Tall`;
  if (layer === 'middle') return part === 'Center' ? null : `Cube_Grass_${part}Center_Tall`;
  return part === 'Center' ? 'Cube_Grass_Bottom_Tall' : `Cube_Grass_${part}Bottom_Tall`;
}

export function autotileIsland(island: IslandDef): TilePiece[] {
  const cells = islandCells(island);
  const dirt = parseCellList(island.dirtTop);
  const y0 = topY(island);
  const out: TilePiece[] = [];
  const sorted = [...cells].sort();
  for (const key of sorted) {
    const [x, z] = key.split(',').map(Number) as [number, number];
    const shape = shapeFor(exposure(cells, x, z));
    const rot = 'rot' in shape ? shape.rot : 0;
    const isDirt = island.top === 'dirt' || dirt.has(key);
    const alt = !isDirt && (x + z) % 2 !== 0;
    if (island.height <= 1) {
      out.push({ asset: singleHeightAsset(shape, isDirt), cell: [x, y0, z], rotY: rot, zone: island.zone, alt, layer: 'top' });
      continue;
    }
    for (let i = 0; i < island.height; i++) {
      const layer = i === 0 ? 'top' : i === island.height - 1 ? 'bottom' : 'middle';
      const asset = tallAsset(shape, layer, isDirt && layer === 'top');
      if (!asset) continue;
      out.push({ asset, cell: [x, y0 - i, z], rotY: rot, zone: island.zone, alt: alt && layer === 'top', layer });
    }
  }
  return out;
}

export function autotile(islands: readonly IslandDef[]): TilePiece[] {
  return islands.flatMap(autotileIsland);
}
