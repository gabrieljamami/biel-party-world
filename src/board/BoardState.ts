/** Match creation, state helpers and hashing. Pure. */
import { Rng, hash32 } from '../core/rng';
import { BALANCE, type ItemId } from '../config/balance';
import type { BoardGraph } from './Pathing';
import { nearestLanding } from './Pathing';
import type { BoardState, GameEvent, MatchConfig, PlayerState } from './types';

export interface RulesCtx {
  g: BoardGraph;
  rng: Rng;
}

export function createMatch(g: BoardGraph, cfg: MatchConfig): BoardState {
  const rng = Rng.fromLabel(cfg.seed, 'board');
  const players: PlayerState[] = cfg.players.map((p, slot) => ({
    slot,
    name: p.name,
    color: p.color,
    control: p.control,
    difficulty: p.difficulty,
    // a plain 1–6 die for everyone (character dice were removed by user decision)
    dieProfile: [1, 2, 3, 4, 5, 6],
    space: g.def.startSpace,
    coins: BALANCE.startCoins,
    stars: 0,
    items: [],
    colorMark: null,
    stats: { minigameCoins: 0, maxCoins: BALANCE.startCoins, eventLandings: 0, spacesMoved: 0, starsBought: 0, minigameWins: 0 },
    status: { thunderBonus: 0, doubleDie: false, usedItem: false, prevSpace: null },
  }));
  const starSpace = g.def.starSpots.length ? rng.pick(g.def.starSpots) : '';
  return {
    version: 1,
    boardId: g.def.id,
    seed: cfg.seed,
    rngState: rng.getState(),
    round: 1,
    totalRounds: cfg.totalRounds,
    turnIndex: 0,
    order: players.map((p) => p.slot),
    players,
    starSpace,
    starPrice: BALANCE.starPrice,
    blueRedMultiplier: 1,
    bonusStarsEnabled: cfg.bonusStars,
    flags: {},
    coinPiles: {},
    phase: { kind: 'start' },
    recentMinigames: [],
    pendingChest: null,
    debugNextRoll: null,
    log: [],
  };
}

export function player(state: BoardState, slot: number): PlayerState {
  const p = state.players[slot];
  if (!p) throw new Error(`No player in slot ${slot}`);
  return p;
}

export function addCoins(state: BoardState, slot: number, delta: number, reason: string, ev: GameEvent[], space?: string): number {
  const p = player(state, slot);
  const before = p.coins;
  p.coins = Math.max(0, Math.min(BALANCE.maxCoins, p.coins + delta));
  const real = p.coins - before;
  if (p.coins > p.stats.maxCoins) p.stats.maxCoins = p.coins;
  if (real !== 0 || delta !== 0) ev.push({ kind: 'coins', slot, delta: real, reason, ...(space ? { space } : {}) });
  return real;
}

export function giveItem(state: BoardState, slot: number, item: ItemId, source: 'space' | 'shop' | 'lucky', ev: GameEvent[]): boolean {
  const p = player(state, slot);
  if (p.items.length >= BALANCE.itemSlots) {
    ev.push({ kind: 'itemLost', slot, item });
    return false;
  }
  p.items.push(item);
  ev.push({ kind: 'itemGained', slot, item, source });
  return true;
}

/**
 * A hit (hazard, crusher, bomb): the player is Dazed and knocks `BALANCE.hitCoinLoss` coins loose,
 * which scatter onto the 3 nearest spaces (PRD §4.3; hearts were removed by user decision).
 */
export function damage(ctx: RulesCtx, state: BoardState, slot: number, _reason: string, ev: GameEvent[]): void {
  const p = player(state, slot);
  const lost = Math.min(p.coins, BALANCE.hitCoinLoss);
  const targets = nearestLanding(ctx.g, p.space, 3);
  const scatter: { space: string; coins: number }[] = [];
  if (lost > 0 && targets.length) {
    const base = Math.floor(lost / targets.length);
    let rem = lost - base * targets.length;
    for (const t of targets) {
      const c = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      if (c > 0) {
        scatter.push({ space: t, coins: c });
        state.coinPiles[t] = (state.coinPiles[t] ?? 0) + c;
      }
    }
  }
  const dropped = scatter.reduce((a, s) => a + s.coins, 0);
  p.coins -= dropped;
  ev.push({ kind: 'dazed', slot, lost: dropped, scatter });
}

export function isLastRounds(state: BoardState): boolean {
  return state.totalRounds >= BALANCE.lastRoundsCount && state.round > state.totalRounds - BALANCE.lastRoundsCount;
}

export function currentSlot(state: BoardState): number {
  return state.order[state.turnIndex]!;
}

/** Last place: fewest stars, then fewest coins, then highest slot. */
export function lastPlace(state: BoardState): number {
  const sorted = state.players.slice().sort((a, b) => a.stars - b.stars || a.coins - b.coins || b.slot - a.slot);
  return sorted[0]!.slot;
}

/** Stable JSON hash (ignores the log). */
export function hashState(state: BoardState): number {
  const { log: _log, ...rest } = state;
  return hash32(stableStringify(rest));
}

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

export function cloneState(state: BoardState): BoardState {
  return JSON.parse(JSON.stringify(state)) as BoardState;
}
