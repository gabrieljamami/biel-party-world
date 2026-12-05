/** Board graph + precomputed distances (TDD §7.3). Pure. */
import type { BoardDef, SpaceDef, ZoneId } from './types';

export interface BoardGraph {
  def: BoardDef;
  spaces: Map<string, SpaceDef>;
  ids: string[]; // sorted
  index: Map<string, number>;
  preds: Map<string, string[]>;
  /** landing-step distance (passing spaces cost 0) with all flags open; Infinity when unreachable */
  dist: Float64Array;
  landingIds: string[];
}

export function buildGraph(def: BoardDef): BoardGraph {
  const spaces = new Map(def.spaces.map((s) => [s.id, s]));
  const ids = def.spaces.map((s) => s.id).sort();
  const index = new Map(ids.map((id, i) => [id, i]));
  const preds = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const s of def.spaces) for (const n of s.next) preds.get(n)?.push(s.id);
  for (const p of preds.values()) p.sort();
  const n = ids.length;
  const dist = new Float64Array(n * n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    // 0-1 BFS: entering a passing space costs 0, a landing space costs 1
    const deque: number[] = [i];
    dist[i * n + i] = 0;
    while (deque.length) {
      const u = deque.shift()!;
      const du = dist[i * n + u]!;
      for (const nxt of spaces.get(ids[u]!)!.next) {
        const v = index.get(nxt);
        if (v === undefined) continue;
        const w = isPassing(spaces.get(nxt)!) ? 0 : 1;
        if (du + w < dist[i * n + v]!) {
          dist[i * n + v] = du + w;
          if (w === 0) deque.unshift(v);
          else deque.push(v);
        }
      }
    }
  }
  const landingIds = ids.filter((id) => !isPassing(spaces.get(id)!));
  return { def, spaces, ids, index, preds, dist, landingIds };
}

export function isPassing(s: SpaceDef): boolean {
  return s.type.startsWith('passing:');
}

export function distance(g: BoardGraph, from: string, to: string): number {
  const a = g.index.get(from);
  const b = g.index.get(to);
  if (a === undefined || b === undefined) return Infinity;
  return g.dist[a * g.ids.length + b]!;
}

export function space(g: BoardGraph, id: string): SpaceDef {
  const s = g.spaces.get(id);
  if (!s) throw new Error(`Unknown space ${id}`);
  return s;
}

/** Evaluate an edge flag expression ('flag' or '!flag'). */
export function flagOk(expr: string | undefined, flags: Record<string, boolean>): boolean {
  if (!expr) return true;
  if (expr.startsWith('!')) return !flags[expr.slice(1)];
  return !!flags[expr];
}

/**
 * Next spaces a walker may take from `from`. Edges into a closed Key Door are only enabled for
 * players holding a Key (the door is the only entrance to the shortcut).
 */
export function enabledNext(g: BoardGraph, from: string, flags: Record<string, boolean>, hasKey: boolean): string[] {
  const s = space(g, from);
  return s.next.filter((n) => {
    if (!flagOk(s.edgeFlags?.[n], flags)) return false;
    const t = g.spaces.get(n);
    if (t?.type === 'passing:door' && !flags[doorFlag(n)] && !hasKey) return false;
    return true;
  });
}

export function doorFlag(spaceId: string): string {
  return `door_${spaceId}`;
}

/** Undirected BFS order from a space (for the Dazed coin scatter). Ties broken by id order. */
export function nearestLanding(g: BoardGraph, from: string, count: number): string[] {
  const seen = new Set([from]);
  let frontier = [from];
  const out: string[] = [];
  while (frontier.length && out.length < count) {
    const next: string[] = [];
    for (const id of frontier) {
      const s = space(g, id);
      const nb = [...s.next, ...(g.preds.get(id) ?? [])].sort();
      for (const n of nb) {
        if (seen.has(n)) continue;
        seen.add(n);
        next.push(n);
      }
    }
    next.sort();
    for (const n of next) {
      if (out.length >= count) break;
      if (!isPassing(space(g, n))) out.push(n);
    }
    frontier = next;
  }
  return out;
}

export function spacesInZone(g: BoardGraph, zone: ZoneId): string[] {
  return g.landingIds.filter((id) => space(g, id).zone === zone);
}

/** Deterministic predecessor of a space (lowest id among incoming non-passing edges, else any). */
export function predecessor(g: BoardGraph, id: string): string {
  const p = g.preds.get(id) ?? [];
  const landing = p.filter((x) => !isPassing(space(g, x)));
  return landing[0] ?? p[0] ?? id;
}

/** Spaces reachable within `steps` landing steps following enabled edges (for AI look-ahead). */
export function walkPaths(
  g: BoardGraph,
  from: string,
  steps: number,
  flags: Record<string, boolean>,
  hasKey: boolean,
): string[][] {
  const out: string[][] = [];
  const rec = (cur: string, left: number, path: string[]) => {
    if (left === 0 || path.length > 40) {
      out.push(path);
      return;
    }
    const opts = enabledNext(g, cur, flags, hasKey);
    if (!opts.length) {
      out.push(path);
      return;
    }
    for (const n of opts) rec(n, isPassing(space(g, n)) ? left : left - 1, [...path, n]);
  };
  rec(from, steps, []);
  return out;
}
