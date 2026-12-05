/** Board JSON validation (TDD §8.4). Pure: returns readable errors and warnings. */
import type { BoardDef } from './types';
import { MANIFEST } from '../assets/manifest.gen';
import { buildGraph, distance, isPassing } from './Pathing';
import { cellKey, islandCells, topY } from './cells';

export interface ValidationReport {
  errors: string[];
  warnings: string[];
}

const EVENT_FLAGS: Record<string, string[]> = { lever_a: ['lever_a'] };

export function validateBoard(def: BoardDef): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  for (const s of def.spaces) {
    if (ids.has(s.id)) errors.push(`Duplicate space id ${s.id}`);
    ids.add(s.id);
  }
  // assets
  for (const p of def.props) if (!(p.asset in MANIFEST)) errors.push(`Unknown prop asset ${p.asset}`);
  for (const t of def.terrain ?? []) if (!(t.asset in MANIFEST)) errors.push(`Unknown terrain asset ${t.asset}`);
  // edges
  for (const s of def.spaces) {
    if (s.next.length === 0) errors.push(`Space ${s.id} has no outgoing edge`);
    for (const n of s.next) if (!ids.has(n)) errors.push(`Space ${s.id} → unknown ${n}`);
    for (const n of Object.keys(s.edgeFlags ?? {})) if (!s.next.includes(n)) errors.push(`edgeFlags of ${s.id} names non-edge ${n}`);
    if (s.type === 'event' && !s.event) errors.push(`Event space ${s.id} has no event id`);
  }
  if (!ids.has(def.startSpace)) errors.push(`startSpace ${def.startSpace} missing`);
  if (errors.length) return { errors, warnings };

  const g = buildGraph(def);
  // reachability + loop through start
  for (const s of def.spaces) {
    if (distance(g, def.startSpace, s.id) === Infinity) errors.push(`Space ${s.id} unreachable from start`);
  }
  const preds = g.preds.get(def.startSpace) ?? [];
  if (!preds.some((p) => distance(g, def.startSpace, p) < Infinity)) errors.push('Board does not loop back to startSpace');

  // counts
  const landing = def.spaces.filter((s) => !isPassing(s)).length;
  if (landing < 40 || landing > 56) warnings.push(`${landing} landing spaces (expected about 48)`);
  const junctions = def.spaces.filter((s) => s.next.length > 1 && !s.edgeFlags).length;
  if (junctions !== 3) errors.push(`Expected exactly 3 junctions, found ${junctions}`);
  const needTypes = ['blue', 'red', 'event', 'lucky', 'item', 'chance', 'duel', 'hazard', 'passing:star', 'passing:shop', 'passing:door'];
  for (const t of needTypes) if (!def.spaces.some((s) => s.type === t)) errors.push(`No space of type ${t}`);
  const blue = def.spaces.filter((s) => s.type === 'blue').length;
  const red = def.spaces.filter((s) => s.type === 'red').length;
  if (blue <= red) warnings.push(`Blue spaces (${blue}) should outnumber red (${red})`);

  // star spots
  if (def.starSpots.length !== 4) errors.push(`Expected exactly 4 starSpots, found ${def.starSpots.length}`);
  for (const id of def.starSpots) {
    const s = g.spaces.get(id);
    if (!s) {
      errors.push(`starSpot ${id} missing`);
      continue;
    }
    if (s.type !== 'passing:star') errors.push(`starSpot ${id} is not passing:star`);
    const d = distance(g, def.startSpace, id);
    if (d < 12 || d > 20) errors.push(`starSpot ${id} is ${d} landing steps from start (want 12–20)`);
  }

  // flags + links
  const produced = new Set<string>();
  for (const s of def.spaces) if (s.event) for (const f of EVENT_FLAGS[s.event] ?? []) produced.add(f);
  for (const s of def.spaces)
    for (const expr of Object.values(s.edgeFlags ?? {})) {
      const f = expr.replace(/^!/, '');
      if (!produced.has(f)) errors.push(`Flag ${f} on ${s.id} is never produced by an event`);
    }
  for (const [name, pair] of Object.entries(def.links)) {
    if (pair.length !== 2 || !ids.has(pair[0]) || !ids.has(pair[1])) errors.push(`Link ${name} is not a pair of existing spaces`);
  }
  for (const [a, b] of def.bridges ?? []) if (!ids.has(a) || !ids.has(b)) errors.push(`Bridge ${a}-${b} names unknown space`);

  // terrain under spaces
  const terrain = new Map<string, number>(); // "x,y,z" set
  const tops = new Set<string>();
  for (const isl of def.islands) {
    const cells = islandCells(isl);
    const y = topY(isl);
    for (const c of cells) {
      const [x, z] = c.split(',').map(Number) as [number, number];
      const k = `${x},${y},${z}`;
      if (tops.has(k)) warnings.push(`Overlapping island cell ${k}`);
      tops.add(k);
      terrain.set(cellKey(x, z), y);
    }
    if (isl.height >= 2) {
      for (const c of cells) {
        const [x, z] = c.split(',').map(Number) as [number, number];
        const strip =
          (!cells.has(cellKey(x - 1, z)) && !cells.has(cellKey(x + 1, z))) ||
          (!cells.has(cellKey(x, z - 1)) && !cells.has(cellKey(x, z + 1)));
        if (strip) errors.push(`Tall island (${isl.zone}) has a 1-wide strip at ${c}`);
      }
    }
  }
  for (const t of def.terrain ?? []) tops.add(t.cell.join(','));
  const used = new Set<string>();
  for (const s of def.spaces) {
    const k = s.cell.join(',');
    if (!tops.has(k)) errors.push(`Space ${s.id} at ${k} has no terrain cell under it`);
    if (used.has(k)) errors.push(`Two spaces share cell ${k}`);
    used.add(k);
  }
  return { errors, warnings };
}
