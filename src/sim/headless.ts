/**
 * Headless match runner (TDD §18.3): BoardState + BoardAI + minigame simulate(). No rendering.
 * Used by scripts/simulate.ts and the determinism test.
 */
import { Rng, createStreams } from '../core/rng';
import { SIM_SKILL } from '../config/balance';
import { SLOT_COLORS, PLAYER_LOOKS } from '../config/palette';
import type { BoardDef, BoardState, GameEvent, Difficulty, MatchConfig, MinigameFormat, MinigameResult } from '../board/types';
import { buildGraph, type BoardGraph } from '../board/Pathing';
import { createMatch } from '../board/BoardState';
import { apply, chooseMinigame } from '../board/BoardRules';
import { decide } from '../players/ai/BoardAI';

export interface SimMinigame {
  id: string;
  formats: readonly MinigameFormat[];
  simulate?: (players: SimPlayer[], format: MinigameFormat, rng: Rng, teams: [number[], number[]]) => MinigameResult;
}

export interface SimPlayer {
  slot: number;
  difficulty: Difficulty;
  human: boolean;
}

/** Generic skill-model simulation (TDD §15.2). */
export function skillSimulate(players: SimPlayer[], format: MinigameFormat, rng: Rng, teams: [number[], number[]]): MinigameResult {
  const score: Record<number, number> = {};
  for (const p of players) score[p.slot] = (p.human ? SIM_SKILL.human : SIM_SKILL[p.difficulty]) + rng.normal() * SIM_SKILL.sigma;
  if (format === 'ffa' || format === 'duel') {
    const order = players.map((p) => p.slot).sort((a, b) => score[b]! - score[a]!);
    const placements = order.map((s) => [s]);
    return { placements, winners: [order[0]!] };
  }
  const avg = (t: number[]) => t.reduce((a, s) => a + score[s]!, 0) / Math.max(1, t.length);
  // 1v3: the solo player needs to beat the team average by a margin to win
  const bias = format === '1v3' ? -0.05 : 0;
  const aWins = avg(teams[0]) + bias > avg(teams[1]);
  const win = aWins ? teams[0] : teams[1];
  const lose = aWins ? teams[1] : teams[0];
  return { placements: [win.slice(), lose.slice()], winners: win.slice() };
}

export const DEFAULT_SIM_POOL: SimMinigame[] = [
  { id: 'coin-shower', formats: ['ffa'] },
  { id: 'spike-floor-frenzy', formats: ['ffa'] },
  { id: 'saw-hop', formats: ['ffa'] },
  { id: 'block-bop', formats: ['ffa'] },
  { id: 'fruit-match', formats: ['ffa'] },
  { id: 'cannon-crossfire', formats: ['1v3'] },
  { id: 'key-keeper', formats: ['1v3'] },
  { id: 'bridge-builders', formats: ['2v2'] },
  { id: 'crab-stampede', formats: ['2v2'] },
  { id: 'bounce-brawl', formats: ['duel', 'ffa', '2v2', '1v3'] },
  { id: 'tile-drop', formats: ['ffa', '2v2', '1v3'] },
  { id: 'obstacle-dash', formats: ['ffa'] },
];

export interface MatchSummary {
  state: BoardState;
  commands: number;
  minigames: string[];
}

export function defaultConfig(seed: number, difficulty: Difficulty, rounds = 10, players = 4): MatchConfig {
  return {
    seed,
    totalRounds: rounds,
    characterDice: false,
    bonusStars: true,
    players: SLOT_COLORS.slice(0, players).map((c) => ({ name: PLAYER_LOOKS[c].name, color: c, control: 'cpu' as const, difficulty })),
  };
}

export function runHeadlessMatch(
  def: BoardDef | BoardGraph,
  cfg: MatchConfig,
  pool: SimMinigame[] = DEFAULT_SIM_POOL,
  hooks: { onEvents?: (ev: GameEvent[], state: BoardState) => void } = {},
): MatchSummary {
  const g = 'spaces' in def && def.spaces instanceof Map ? (def as BoardGraph) : buildGraph(def as BoardDef);
  const state = createMatch(g, cfg);
  const streams = createStreams(cfg.seed);
  const minigames: string[] = [];
  let commands = 0;
  const emit = (ev: GameEvent[]) => hooks.onEvents?.(ev, state);
  const simPlayers: SimPlayer[] = state.players.map((p) => ({ slot: p.slot, difficulty: p.difficulty, human: p.control === 'human' }));
  while (state.phase.kind !== 'gameOver') {
    if (++commands > 200000) throw new Error('Headless match did not terminate');
    const ph = state.phase;
    if (ph.kind === 'roundEnd') {
      const id = chooseMinigame(g, state, pool, ph.format);
      minigames.push(id);
      const def = pool.find((d) => d.id === id)!;
      const rng = streams.minigame(state.round, id);
      const sim = def.simulate ?? skillSimulate;
      emit(apply(g, state, { kind: 'minigameResult', result: sim(simPlayers, ph.format, rng, ph.teams) }));
      continue;
    }
    if (ph.kind === 'duel') {
      const rng = streams.minigame(state.round * 100 + ph.slot, 'duel');
      const duelists = simPlayers.filter((p) => p.slot === ph.slot || p.slot === ph.target);
      emit(apply(g, state, { kind: 'minigameResult', result: skillSimulate(duelists, 'duel', rng, [[ph.slot], [ph.target]]) }));
      continue;
    }
    const slot = 'slot' in ph ? ph.slot : 0;
    const p = state.players[slot]!;
    emit(apply(g, state, decide(g, state, slot, p.difficulty, streams.cpu(slot))));
  }
  return { state, commands, minigames };
}
