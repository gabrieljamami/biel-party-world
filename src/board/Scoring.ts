/** Payouts, bonus stars and final ranking (TDD §7.5, §15.3). Pure. */
import { BALANCE } from '../config/balance';
import type { BonusKind, BoardState, GameEvent, MinigameFormat, MinigameResult } from './types';
import { addCoins, player, type RulesCtx } from './BoardState';
import type { Rng } from '../core/rng';

/** Coins each slot receives for a minigame result. Ties share the higher FFA reward. */
export function payoutDeltas(state: BoardState, format: MinigameFormat, result: MinigameResult, duelWager = 0): number[] {
  const deltas = state.players.map(() => 0);
  if (format === 'ffa') {
    let ahead = 0;
    const table: readonly number[] = state.players.length > 4 ? BALANCE.minigameFfaPayoutBig : BALANCE.minigameFfaPayout;
    for (const group of result.placements) {
      const reward = table[ahead] ?? 0;
      for (const s of group) deltas[s] = reward;
      ahead += group.length;
    }
  } else if (format === 'duel') {
    const [w] = result.winners;
    if (result.winners.length === 1 && w !== undefined) {
      const loser = result.placements.flat().find((s) => s !== w);
      if (loser !== undefined) {
        const amt = Math.min(duelWager, player(state, loser).coins);
        deltas[w] = amt;
        deltas[loser] = -amt;
      }
    }
  } else {
    for (const s of result.winners) deltas[s] = BALANCE.minigameTeamPayout;
  }
  return deltas;
}

export function applyPayout(
  state: BoardState,
  format: MinigameFormat,
  result: MinigameResult,
  ev: GameEvent[],
  duelWager = 0,
): number[] {
  const deltas = payoutDeltas(state, format, result, duelWager);
  ev.push({ kind: 'payout', format, deltas, winners: result.winners.slice() });
  deltas.forEach((d, slot) => {
    if (d === 0) return;
    const real = addCoins(state, slot, d, format === 'duel' ? 'duel' : 'minigame', ev);
    if (real > 0) player(state, slot).stats.minigameCoins += real;
  });
  for (const w of result.winners) player(state, w).stats.minigameWins++;
  return deltas;
}

const BONUS_STAT: Record<BonusKind, (s: BoardState, slot: number) => number> = {
  minigame: (s, slot) => player(s, slot).stats.minigameCoins,
  coin: (s, slot) => player(s, slot).stats.maxCoins,
  event: (s, slot) => player(s, slot).stats.eventLandings,
};

/** Awards the three bonus stars; ties: every tied player gets it (D13). */
export function awardBonusStars(state: BoardState, ev: GameEvent[]): void {
  for (const bonus of ['minigame', 'coin', 'event'] as const) {
    const values = state.players.map((p) => BONUS_STAT[bonus](state, p.slot));
    const best = Math.max(...values);
    const slots = best > 0 ? state.players.filter((p) => values[p.slot] === best).map((p) => p.slot) : [];
    for (const s of slots) player(state, s).stars = Math.min(BALANCE.maxStars, player(state, s).stars + 1);
    ev.push({ kind: 'bonusStar', bonus, slots, values });
  }
}

/** Final ranking: stars, then coins, then a dice roll-off. */
export function finalRanking(state: BoardState, rng: Rng): { ranking: number[]; rollOff: number[] | null } {
  const rolls = state.players.map(() => 0);
  let usedRollOff = false;
  const sorted = state.players.slice().sort((a, b) => b.stars - a.stars || b.coins - a.coins);
  // roll-off only among players fully tied
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]!;
      const b = sorted[j]!;
      if (a.stars === b.stars && a.coins === b.coins) usedRollOff = true;
    }
  }
  if (usedRollOff) {
    for (const p of state.players) rolls[p.slot] = rng.int(1, 6) * 10 + rng.int(0, 9) + (7 - p.slot) * 0.01;
    sorted.sort((a, b) => b.stars - a.stars || b.coins - a.coins || rolls[b.slot]! - rolls[a.slot]!);
  }
  return { ranking: sorted.map((p) => p.slot), rollOff: usedRollOff ? rolls.map((r) => Math.floor(r / 10)) : null };
}

/** Current standings (used for HUD placement badges): stars then coins. */
export function standings(state: BoardState): number[] {
  return state.players
    .slice()
    .sort((a, b) => b.stars - a.stars || b.coins - a.coins || a.slot - b.slot)
    .map((p) => p.slot);
}

export function formatFromMarks(marks: ('blue' | 'red')[]): { format: MinigameFormat; teams: [number[], number[]] } {
  const blue = marks.map((m, i) => (m === 'blue' ? i : -1)).filter((i) => i >= 0);
  const red = marks.map((m, i) => (m === 'red' ? i : -1)).filter((i) => i >= 0);
  if (blue.length === 0 || red.length === 0) return { format: 'ffa', teams: [marks.map((_, i) => i), []] };
  if (blue.length === red.length) return { format: '2v2', teams: [blue, red] };
  // 1v3: the solo side first
  return blue.length < red.length ? { format: '1v3', teams: [blue, red] } : { format: '1v3', teams: [red, blue] };
}

export function selectMinigame(
  ctx: RulesCtx,
  state: BoardState,
  pool: readonly { id: string; formats: readonly MinigameFormat[] }[],
  format: MinigameFormat,
): string {
  const eligible = pool.filter((d) => d.formats.includes(format)).map((d) => d.id);
  if (!eligible.length) throw new Error(`No minigame for format ${format}`);
  return pickFresh(state, eligible, ctx.rng);
}

/**
 * No repeats until every eligible game has been played (`recentMinigames` holds the current cycle).
 * When all eligible games are used up, their cycle restarts, avoiding the game played last.
 */
export function pickFresh(state: BoardState, eligible: readonly string[], rng: Rng): string {
  const played = state.recentMinigames;
  const fresh = eligible.filter((id) => !played.includes(id));
  let id: string;
  if (fresh.length) id = rng.pick(fresh);
  else {
    const last = played[played.length - 1];
    const options = eligible.length > 1 ? eligible.filter((x) => x !== last) : eligible;
    id = rng.pick(options);
    state.recentMinigames = played.filter((x) => !eligible.includes(x));
  }
  state.recentMinigames = [...state.recentMinigames, id];
  return id;
}
