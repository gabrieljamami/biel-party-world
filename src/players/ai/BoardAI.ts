/** Board AI (TDD §16.1). Pure: decide(state) → Command using rng.cpu. */
import type { Rng } from '../../core/rng';
import { BALANCE, ITEM_PRICES, type ItemId } from '../../config/balance';
import type { BoardState, Command, Decision, Difficulty, SpaceType } from '../../board/types';
import type { BoardGraph } from '../../board/Pathing';
import { distance, enabledNext, space, walkPaths, isPassing } from '../../board/Pathing';
import { decisionAnswers, legalCommands } from '../../board/BoardRules';
import { ITEMS } from '../../board/Items';

const SPACE_VALUE: Partial<Record<SpaceType, number>> = {
  blue: 3,
  red: -3,
  hazard: -4,
  item: 2.5,
  lucky: 2.5,
  chance: 0.5,
  duel: 0.5,
  event: 0.5,
};

export function decide(g: BoardGraph, state: BoardState, slot: number, difficulty: Difficulty, rng: Rng): Command {
  const ph = state.phase;
  switch (ph.kind) {
    case 'start':
    case 'turnEnd':
      return { kind: 'continue' };
    case 'rolling':
      return { kind: 'stopDie' };
    case 'preRoll': {
      const item = chooseItem(g, state, slot, difficulty, rng);
      return item ? { kind: 'useItem', item } : { kind: 'roll' };
    }
    case 'decision':
      return { kind: 'answer', value: answerDecision(g, state, slot, ph.decision, difficulty, rng) };
    default: {
      const legal = legalCommands(g, state);
      return legal[0] ?? { kind: 'continue' };
    }
  }
}

function starDist(g: BoardGraph, state: BoardState, from: string): number {
  return distance(g, from, state.starSpace);
}

function chooseItem(g: BoardGraph, state: BoardState, slot: number, d: Difficulty, rng: Rng): ItemId | null {
  const p = state.players[slot]!;
  const usable = legalCommands(g, state)
    .filter((c): c is { kind: 'useItem'; item: ItemId } => c.kind === 'useItem')
    .map((c) => c.item);
  if (!usable.length) return null;
  if (d === 'easy') return rng.chance(0.3) ? rng.pick(usable) : null;
  const dist = starDist(g, state, p.space);
  const canBuy = p.coins >= state.starPrice;
  const maxRoll = Math.max(...p.dieProfile);
  if (canBuy && usable.includes('star_compass') && dist > 2) return 'star_compass';
  if (canBuy && dist > 0 && dist <= maxRoll * 2 && dist > maxRoll && usable.includes('double_die')) return 'double_die';
  if (canBuy && dist > 0 && dist <= maxRoll + BALANCE.thunderBonus && dist > maxRoll - 2 && usable.includes('thunder_dash'))
    return 'thunder_dash';
  if (d === 'hard') {
    if (usable.includes('gem_warp')) {
      // warp if someone else is much closer to the star
      const best = state.players
        .filter((q) => q.slot !== slot)
        .some((q) => starDist(g, state, q.space) + 6 < dist);
      if (best && canBuy) return 'gem_warp';
    }
    if (usable.includes('double_die') && dist > 8) return 'double_die';
  }
  return null;
}

function pathValue(g: BoardGraph, state: BoardState, path: string[], slot: number, d: Difficulty): number {
  const p = state.players[slot]!;
  let v = 0;
  let steps = 0;
  for (const id of path) {
    const s = space(g, id);
    if (id === state.starSpace && p.coins >= state.starPrice) v += 40 / (1 + steps * 0.15);
    if (s.type === 'passing:shop' && d === 'hard' && p.items.length < 2 && p.coins >= 15) v += 2;
    if (!isPassing(s)) {
      steps++;
      const sv = SPACE_VALUE[s.type] ?? 0;
      v += sv * (1 - steps * 0.06);
    }
    v += (state.coinPiles[id] ?? 0) * 0.8;
  }
  return v;
}

function chooseJunction(g: BoardGraph, state: BoardState, slot: number, options: string[], d: Difficulty, rng: Rng): string {
  const p = state.players[slot]!;
  if (d === 'easy') return rng.pick(options);
  if (d === 'normal') {
    if (p.coins >= state.starPrice) {
      let best = options[0]!;
      let bestD = Infinity;
      for (const o of options) {
        const dd = starDist(g, state, o);
        if (dd < bestD) {
          bestD = dd;
          best = o;
        }
      }
      return best;
    }
    // more blue in the next 6
    let best = options[0]!;
    let bestScore = -Infinity;
    for (const o of options) {
      const paths = walkPaths(g, o, 5, state.flags, p.items.includes('key'));
      const score =
        paths.reduce((acc, path) => acc + [o, ...path].filter((id) => space(g, id).type === 'blue').length, 0) /
        Math.max(1, paths.length);
      if (score > bestScore) {
        bestScore = score;
        best = o;
      }
    }
    return best;
  }
  // hard: expected value over the next 10 spaces
  let best = options[0]!;
  let bestScore = -Infinity;
  for (const o of options) {
    const paths = walkPaths(g, o, 9, state.flags, p.items.includes('key'));
    const score = paths.reduce((acc, path) => acc + pathValue(g, state, [o, ...path], slot, d), 0) / Math.max(1, paths.length);
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

function answerDecision(
  g: BoardGraph,
  state: BoardState,
  slot: number,
  dec: Decision,
  d: Difficulty,
  rng: Rng,
): string | number | boolean {
  const p = state.players[slot]!;
  const answers = decisionAnswers(state, slot, dec);
  switch (dec.kind) {
    case 'junction':
      return chooseJunction(g, state, slot, dec.options, d, rng);
    case 'buyStar':
      return true;
    case 'bridgeToll':
      return d === 'easy' ? rng.chance(0.7) : p.coins >= dec.price + (d === 'hard' ? 0 : 2);
    case 'chestPick':
      return rng.int(0, 2);
    case 'shop': {
      if (d === 'easy') return '';
      const dist = starDist(g, state, p.space);
      const has = (it: ItemId) => answers.includes(it);
      if (d === 'normal') {
        if (dist <= 6 && p.coins >= state.starPrice + ITEM_PRICES.thunder_dash && has('thunder_dash')) return 'thunder_dash';
        return '';
      }
      if (p.coins >= 40 && has('star_compass')) return 'star_compass';
      if (!p.items.includes('key') && p.coins >= state.starPrice + ITEM_PRICES.key && has('key')) return 'key';
      if (p.coins >= state.starPrice + ITEM_PRICES.double_die && has('double_die')) return 'double_die';
      return '';
    }
    case 'duelTarget': {
      const cands = dec.candidates;
      if (d === 'easy') return rng.pick(cands);
      if (d === 'normal') return cands.slice().sort((a, b) => state.players[b]!.coins - state.players[a]!.coins || a - b)[0]!;
      const skill = (s: number) => {
        const q = state.players[s]!;
        if (q.control === 'human') return 0.6;
        return q.difficulty === 'easy' ? 0.35 : q.difficulty === 'normal' ? 0.55 : 0.75;
      };
      return cands
        .slice()
        .sort((a, b) => (1 - skill(b)) * state.players[b]!.coins - (1 - skill(a)) * state.players[a]!.coins || a - b)[0]!;
    }
  }
}

/** Whether a decision belongs to the given slot (all decisions do; helper for UI). */
export function canUseItem(state: BoardState, slot: number, item: ItemId): boolean {
  return ITEMS[item].canUse(state, slot);
}

export function junctionHint(g: BoardGraph, state: BoardState, slot: number): string[] {
  const p = state.players[slot]!;
  return enabledNext(g, p.space, state.flags, p.items.includes('key'));
}
