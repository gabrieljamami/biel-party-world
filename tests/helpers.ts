import type { BoardDef, BoardState, Command, GameEvent, MatchConfig, SpaceDef } from '../src/board/types';
import { buildGraph, type BoardGraph } from '../src/board/Pathing';
import { createMatch } from '../src/board/BoardState';
import { apply, forceNextRoll } from '../src/board/BoardRules';

type S = Partial<SpaceDef> & { id: string; next: string[] };

/** Tiny hand-made board: spaces default to blue in zone meadow on distinct cells. */
export function makeBoard(spaces: S[], extra: Partial<BoardDef> = {}): BoardDef {
  return {
    id: 'test',
    name: 'Test',
    gridSize: 2,
    islands: [{ zone: 'meadow', top: 'grass', height: 1, cells: ['0,0:40,0'] }],
    props: [],
    links: {},
    starSpots: [],
    startSpace: spaces[0]!.id,
    cameraBounds: { min: [0, 0, 0], max: [1, 1, 1] },
    ...extra,
    spaces: spaces.map((s, i) => ({ type: 'blue', cell: [i, 0, 0], zone: 'meadow', ...s }) as SpaceDef),
  };
}

/** A loop s0 → s1 → … → s(n-1) → s0 of blue spaces. */
export function loop(n: number, overrides: Record<string, Partial<SpaceDef>> = {}): S[] {
  return Array.from({ length: n }, (_, i) => ({ id: `s${i}`, next: [`s${(i + 1) % n}`], ...overrides[`s${i}`] }));
}

export function makeCfg(n = 4, seed = 1, extra: Partial<MatchConfig> = {}): MatchConfig {
  const colors = ['blue', 'pink', 'green', 'orange'] as const;
  return {
    seed,
    totalRounds: 10,
    characterDice: false,
    bonusStars: true,
    players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: colors[i]!, control: 'cpu' as const, difficulty: 'normal' as const })),
    ...extra,
  };
}

export interface Fixture {
  g: BoardGraph;
  s: BoardState;
  run(cmd: Command): GameEvent[];
  /** start the match and set turn order to slot order */
  begin(): GameEvent[];
  roll(face: number): GameEvent[];
}

export function fixture(def: BoardDef, cfg: MatchConfig = makeCfg()): Fixture {
  const g = buildGraph(def);
  const s = createMatch(g, cfg);
  const f: Fixture = {
    g,
    s,
    run: (cmd) => apply(g, s, cmd),
    begin() {
      const ev = apply(g, s, { kind: 'continue' });
      s.order = s.players.map((p) => p.slot);
      s.turnIndex = 0;
      s.phase = { kind: 'preRoll', slot: 0 };
      return ev;
    },
    roll(face) {
      forceNextRoll(s, face);
      return [...apply(g, s, { kind: 'roll' }), ...apply(g, s, { kind: 'stopDie' })];
    },
  };
  return f;
}

export function kinds(ev: GameEvent[]): string[] {
  return ev.map((e) => e.kind);
}
