/**
 * Rules engine: commands in, events out (TDD §7.2, D5). Mutates state, returns events.
 * Pure: the only randomness is the board RNG stored in state.rngState.
 */
import { Rng } from '../core/rng';
import { BALANCE, SHOP_STOCK, ITEM_PRICES, type ItemId } from '../config/balance';
import {
  IllegalCommand,
  type BoardState,
  type ColorMark,
  type Command,
  type Decision,
  type GameEvent,
  type MinigameFormat,
  type Resume,
  type SpaceDef,
} from './types';
import type { BoardGraph } from './Pathing';
import { doorFlag, enabledNext, isPassing, space } from './Pathing';
import { addCoins, currentSlot, damage, giveItem, isLastRounds, player, type RulesCtx } from './BoardState';
import { ITEMS, rollItem } from './Items';
import { openChest, runEvent, tollPaid, tollRefused } from './Events';
import { applyPayout, awardBonusStars, finalRanking, formatFromMarks, selectMinigame } from './Scoring';

export { IllegalCommand };

const MAX_LOG = 400;

function withRng<T>(g: BoardGraph, state: BoardState, fn: (ctx: RulesCtx) => T): T {
  const rng = new Rng(0);
  rng.setState(state.rngState);
  const out = fn({ g, rng });
  state.rngState = rng.getState();
  return out;
}

export function apply(g: BoardGraph, state: BoardState, cmd: Command): GameEvent[] {
  if (!isLegal(g, state, cmd)) {
    throw new IllegalCommand(`Illegal command ${JSON.stringify(cmd)} in phase ${state.phase.kind}`);
  }
  const ev: GameEvent[] = [];
  withRng(g, state, (ctx) => step(ctx, state, cmd, ev));
  state.log.push(...ev);
  if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG);
  return ev;
}

function isLegal(g: BoardGraph, state: BoardState, cmd: Command): boolean {
  return legalCommands(g, state).some((c) => sameCommand(c, cmd));
}

function sameCommand(a: Command, b: Command): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'useItem' && b.kind === 'useItem') return a.item === b.item;
  if (a.kind === 'answer' && b.kind === 'answer') return a.value === b.value;
  return true;
}

/** Commands legal right now. minigameResult is legal in roundEnd/duel phases with any payload. */
export function legalCommands(g: BoardGraph, state: BoardState): Command[] {
  const ph = state.phase;
  switch (ph.kind) {
    case 'start':
    case 'turnEnd':
      return [{ kind: 'continue' }];
    case 'preRoll': {
      const p = player(state, ph.slot);
      const out: Command[] = [{ kind: 'roll' }];
      if (!p.status.usedItem) {
        const seen = new Set<ItemId>();
        for (const it of p.items) {
          if (seen.has(it)) continue;
          seen.add(it);
          if (ITEMS[it].canUse(state, ph.slot)) out.push({ kind: 'useItem', item: it });
        }
      }
      return out;
    }
    case 'rolling':
      return [{ kind: 'stopDie' }];
    case 'decision':
      return decisionAnswers(state, ph.slot, ph.decision).map((value) => ({ kind: 'answer', value }));
    case 'roundEnd':
    case 'duel':
      return [{ kind: 'minigameResult', result: { placements: [], winners: [] } }];
    case 'gameOver':
      return [];
  }
}

export function decisionAnswers(state: BoardState, slot: number, d: Decision): (string | number | boolean)[] {
  switch (d.kind) {
    case 'junction':
      return d.options.slice();
    case 'buyStar':
    case 'bridgeToll':
      return [true, false];
    case 'shop': {
      const p = player(state, slot);
      const affordable = d.stock.filter((s) => s.price <= p.coins && p.items.length < BALANCE.itemSlots).map((s) => s.item);
      return ['', ...affordable];
    }
    case 'chestPick':
      return [0, 1, 2];
    case 'duelTarget':
      return d.candidates.slice();
  }
}

// --------------------------------------------------------------------------------------------

function step(ctx: RulesCtx, state: BoardState, cmd: Command, ev: GameEvent[]): void {
  const ph = state.phase;
  switch (cmd.kind) {
    case 'continue':
      if (ph.kind === 'start') return startMatch(ctx, state, ev);
      if (ph.kind === 'turnEnd') return nextTurn(ctx, state, ev);
      return;
    case 'useItem': {
      if (ph.kind !== 'preRoll') return;
      const p = player(state, ph.slot);
      const i = p.items.indexOf(cmd.item);
      p.items.splice(i, 1);
      p.status.usedItem = true;
      ev.push({ kind: 'itemUsed', slot: ph.slot, item: cmd.item });
      ITEMS[cmd.item].use(ctx, state, ph.slot, ev);
      return;
    }
    case 'roll': {
      if (ph.kind !== 'preRoll') return;
      const p = player(state, ph.slot);
      const dice = p.status.doubleDie ? 2 : 1;
      state.phase = { kind: 'rolling', slot: ph.slot, dice };
      ev.push({ kind: 'rollStart', slot: ph.slot, dice, profile: p.dieProfile.slice() });
      return;
    }
    case 'stopDie': {
      if (ph.kind !== 'rolling') return;
      const p = player(state, ph.slot);
      const faces: number[] = [];
      for (let i = 0; i < ph.dice; i++) {
        if (state.debugNextRoll !== null && i === 0) {
          faces.push(state.debugNextRoll);
        } else {
          faces.push(p.dieProfile[ctx.rng.int(0, p.dieProfile.length - 1)]!);
        }
      }
      if (state.debugNextRoll !== null) state.debugNextRoll = null;
      const total = faces.reduce((a, b) => a + b, 0);
      const bonus = p.status.thunderBonus;
      ev.push({ kind: 'roll', slot: ph.slot, faces, total, bonus });
      p.status.thunderBonus = 0;
      p.status.doubleDie = false;
      walk(ctx, state, ph.slot, total + bonus, null, ev);
      return;
    }
    case 'answer':
      if (ph.kind !== 'decision') return;
      return answer(ctx, state, ph.slot, ph.decision, ph.resume, cmd.value, ev);
    case 'minigameResult':
      if (ph.kind === 'roundEnd') {
        applyPayout(state, ph.format, cmd.result, ev);
        return endRound(ctx, state, ev);
      }
      if (ph.kind === 'duel') {
        applyPayout(state, 'duel', cmd.result, ev, ph.wager);
        return advanceAfterTurn(ctx, state, ev);
      }
      return;
  }
}

function startMatch(ctx: RulesCtx, state: BoardState, ev: GameEvent[]): void {
  // d10 roll-off for turn order; ties broken by re-rolls (then slot)
  const rolls = state.players.map(() => ctx.rng.int(1, 10));
  const tieBreak = state.players.map(() => ctx.rng.next());
  const order = state.players
    .map((p) => p.slot)
    .sort((a, b) => rolls[b]! - rolls[a]! || tieBreak[b]! - tieBreak[a]! || a - b);
  state.order = order;
  state.turnIndex = 0;
  ev.push({ kind: 'turnOrder', rolls, order });
  beginRound(ctx, state, ev);
}

function beginRound(ctx: RulesCtx, state: BoardState, ev: GameEvent[]): void {
  for (const p of state.players) p.colorMark = null;
  const last = isLastRounds(state);
  ev.push({ kind: 'roundStart', round: state.round, lastRounds: last });
  // (the last-5-rounds twist wheel was removed by user decision)
  state.blueRedMultiplier = last ? 2 : 1;
  state.turnIndex = 0;
  startTurn(state, ev);
}

function startTurn(state: BoardState, ev: GameEvent[]): void {
  const slot = currentSlot(state);
  const p = player(state, slot);
  p.status.usedItem = false;
  state.phase = { kind: 'preRoll', slot };
  ev.push({ kind: 'turnStart', slot });
}

function nextTurn(ctx: RulesCtx, state: BoardState, ev: GameEvent[]): void {
  advanceAfterTurn(ctx, state, ev);
}

function advanceAfterTurn(ctx: RulesCtx, state: BoardState, ev: GameEvent[]): void {
  state.turnIndex++;
  if (state.turnIndex < state.order.length) return startTurn(state, ev);
  // everyone moved: round end → minigame format
  const marks = state.players.map((p) => {
    const m: ColorMark = p.colorMark ?? 'green';
    return m === 'green' ? ctx.rng.pick(['blue', 'red'] as const) : m;
  });
  state.players.forEach((p, i) => (p.colorMark = marks[i]!));
  const { format, teams } = formatFromMarks(marks as ('blue' | 'red')[]);
  state.phase = { kind: 'roundEnd', format, teams };
  ev.push({ kind: 'roundEnd', round: state.round, marks, format, teams });
}

function endRound(ctx: RulesCtx, state: BoardState, ev: GameEvent[]): void {
  if (state.round >= state.totalRounds) {
    if (state.bonusStarsEnabled) awardBonusStars(state, ev);
    const { ranking, rollOff } = finalRanking(state, ctx.rng);
    state.phase = { kind: 'gameOver', ranking };
    ev.push({ kind: 'gameOver', ranking, rollOff });
    return;
  }
  state.round++;
  beginRound(ctx, state, ev);
}

// ---------------------------------------------------------------------------------------------
// Movement (TDD §7.3)

function hasKey(state: BoardState, slot: number): boolean {
  return player(state, slot).items.includes('key');
}

function walk(ctx: RulesCtx, state: BoardState, slot: number, remaining: number, chosen: string | null, ev: GameEvent[]): void {
  const p = player(state, slot);
  while (remaining > 0) {
    let to = chosen;
    chosen = null;
    if (!to) {
      const opts = enabledNext(ctx.g, p.space, state.flags, hasKey(state, slot));
      if (opts.length === 0) break;
      if (opts.length > 1) {
        state.phase = { kind: 'decision', slot, decision: { kind: 'junction', options: opts }, resume: { kind: 'move', remaining } };
        return;
      }
      to = opts[0]!;
    }
    const from = p.space;
    p.status.prevSpace = from;
    p.space = to;
    p.stats.spacesMoved++;
    const s = space(ctx.g, to);
    const passing = isPassing(s);
    if (!passing) remaining--;
    ev.push({ kind: 'hop', slot, from, to, remaining });
    collectPile(state, slot, to, ev);
    if (passing) {
      const d = passingInteraction(state, slot, s, ev);
      if (d) {
        state.phase = { kind: 'decision', slot, decision: d, resume: { kind: 'move', remaining } };
        return;
      }
    }
  }
  land(ctx, state, slot, ev);
}

function collectPile(state: BoardState, slot: number, at: string, ev: GameEvent[]): void {
  const c = state.coinPiles[at];
  if (!c) return;
  delete state.coinPiles[at];
  ev.push({ kind: 'pileCollected', slot, space: at, coins: c });
  addCoins(state, slot, c, 'pile', ev, at);
}

function passingInteraction(state: BoardState, slot: number, s: SpaceDef, ev: GameEvent[]): Decision | null {
  const p = player(state, slot);
  if (s.type === 'passing:star') {
    if (s.id !== state.starSpace || p.coins < state.starPrice) return null;
    return { kind: 'buyStar', price: state.starPrice };
  }
  if (s.type === 'passing:shop') {
    if (p.items.length >= BALANCE.itemSlots) return null;
    const stock = SHOP_STOCK.map((item) => ({ item, price: ITEM_PRICES[item] }));
    if (!stock.some((x) => x.price <= p.coins)) return null;
    return { kind: 'shop', stock };
  }
  if (s.type === 'passing:door') {
    const f = doorFlag(s.id);
    if (!state.flags[f]) {
      const i = p.items.indexOf('key');
      if (i >= 0) {
        p.items.splice(i, 1);
        state.flags[f] = true;
        ev.push({ kind: 'itemUsed', slot, item: 'key' });
        ev.push({ kind: 'doorOpened', slot, space: s.id });
        ev.push({ kind: 'flag', flag: f, value: true, slot });
      }
    }
  }
  return null;
}

function markOf(type: SpaceDef['type']): ColorMark {
  if (type === 'blue') return 'blue';
  if (type === 'red' || type === 'hazard') return 'red';
  return 'green';
}

function land(ctx: RulesCtx, state: BoardState, slot: number, ev: GameEvent[]): void {
  const p = player(state, slot);
  const s = space(ctx.g, p.space);
  const mark = markOf(s.type);
  p.colorMark = mark;
  ev.push({ kind: 'landed', slot, space: s.id, type: s.type, mark });
  const decision = resolveLanding(ctx, state, slot, s, ev);
  if (decision) {
    state.phase = { kind: 'decision', slot, decision, resume: { kind: 'land' } };
    return;
  }
  endTurn(state, slot, ev);
}

function resolveLanding(ctx: RulesCtx, state: BoardState, slot: number, s: SpaceDef, ev: GameEvent[]): Decision | null {
  const p = player(state, slot);
  const mult = state.blueRedMultiplier;
  switch (s.type) {
    case 'blue':
      addCoins(state, slot, BALANCE.blueCoins * mult, 'blue', ev, s.id);
      return null;
    case 'red':
      addCoins(state, slot, -BALANCE.redCoins * mult, 'red', ev, s.id);
      return null;
    case 'hazard':
      damage(ctx, state, slot, 'hazard', ev);
      return null;
    case 'item':
      giveItem(state, slot, rollItem(ctx), 'space', ev);
      return null;
    case 'lucky': {
      const w = BALANCE.minigameCoinsLuckyWeights;
      const outcome = ctx.rng.weighted([
        ['coins5', w.coins5],
        ['coins10', w.coins10],
        ['item', w.item],
        ['swap', w.swap],
      ] as const);
      if (outcome === 'swap' && state.players.length > 1) {
        const target = ctx.rng.pick(state.players.filter((q) => q.slot !== slot).map((q) => q.slot));
        ev.push({ kind: 'lucky', slot, outcome, target });
        const q = player(state, target);
        const a = p.space;
        const b = q.space;
        p.space = b;
        q.space = a;
        ev.push({ kind: 'teleport', slot, from: a, to: b, via: 'swap' });
        ev.push({ kind: 'teleport', slot: target, from: b, to: a, via: 'swap' });
      } else if (outcome === 'item') {
        ev.push({ kind: 'lucky', slot, outcome });
        giveItem(state, slot, rollItem(ctx), 'lucky', ev);
      } else {
        const amt = outcome === 'coins10' ? BALANCE.luckyCoins[1] : BALANCE.luckyCoins[0];
        ev.push({ kind: 'lucky', slot, outcome: outcome === 'swap' ? 'coins5' : outcome });
        addCoins(state, slot, amt, 'lucky', ev, s.id);
      }
      return null;
    }
    case 'chance': {
      p.stats.eventLandings++;
      if (state.players.length < 2) return null;
      const pair = ctx.rng.shuffle(state.players.map((q) => q.slot)).slice(0, 2);
      const a = pair[0]!;
      const b = pair[1]!;
      const w = BALANCE.chanceWeights;
      const outcome = ctx.rng.weighted([
        ['swapCoins', w.swapCoins],
        ['giveCoins', w.giveCoins],
        ['swapStars', w.swapStars],
      ] as const);
      const pa = player(state, a);
      const pb = player(state, b);
      if (outcome === 'swapCoins') {
        const ca = pa.coins;
        const cb = pb.coins;
        ev.push({ kind: 'chance', a, b, outcome, amount: Math.abs(ca - cb) });
        addCoins(state, a, cb - ca, 'chance', ev);
        addCoins(state, b, ca - cb, 'chance', ev);
      } else if (outcome === 'giveCoins') {
        const amt = Math.min(BALANCE.chanceGiveCoins, pa.coins);
        ev.push({ kind: 'chance', a, b, outcome, amount: amt });
        addCoins(state, a, -amt, 'chance', ev);
        addCoins(state, b, amt, 'chance', ev);
      } else {
        ev.push({ kind: 'chance', a, b, outcome, amount: Math.abs(pa.stars - pb.stars) });
        const t = pa.stars;
        pa.stars = pb.stars;
        pb.stars = t;
      }
      return null;
    }
    case 'duel': {
      const candidates = state.players.filter((q) => q.slot !== slot).map((q) => q.slot);
      if (!candidates.length) return null;
      return { kind: 'duelTarget', candidates, wager: BALANCE.duelWagers[1] };
    }
    case 'event': {
      p.stats.eventLandings++;
      if (!s.event) return null;
      return runEvent(ctx, state, slot, s.event, ev).decision ?? null;
    }
    default:
      return null;
  }
}

function endTurn(state: BoardState, slot: number, ev: GameEvent[]): void {
  state.phase = { kind: 'turnEnd', slot };
  ev.push({ kind: 'turnEnd', slot });
}

function answer(
  ctx: RulesCtx,
  state: BoardState,
  slot: number,
  d: Decision,
  resume: Resume,
  value: string | number | boolean,
  ev: GameEvent[],
): void {
  const p = player(state, slot);
  const resumeWalk = (chosen: string | null) => {
    if (resume.kind === 'move') walk(ctx, state, slot, resume.remaining, chosen, ev);
    else endTurn(state, slot, ev);
  };
  switch (d.kind) {
    case 'junction':
      return resumeWalk(String(value));
    case 'buyStar':
      if (value === true) {
        addCoins(state, slot, -d.price, 'star', ev);
        p.stars = Math.min(BALANCE.maxStars, p.stars + 1);
        p.stats.starsBought++;
        const old = state.starSpace;
        const others = ctx.g.def.starSpots.filter((x) => x !== old);
        state.starSpace = others.length ? ctx.rng.pick(others) : old;
        ev.push({ kind: 'starBought', slot, space: old, price: d.price, newStarSpace: state.starSpace });
      }
      return resumeWalk(null);
    case 'shop':
      if (value !== '') {
        const item = value as ItemId;
        const price = ITEM_PRICES[item];
        addCoins(state, slot, -price, 'shop', ev);
        giveItem(state, slot, item, 'shop', ev);
      }
      return resumeWalk(null);
    case 'bridgeToll':
      if (value === true) tollPaid(state, slot, ev);
      else tollRefused(state, slot, ev);
      return endTurn(state, slot, ev);
    case 'chestPick':
      openChest(ctx, state, slot, Number(value), ev);
      return endTurn(state, slot, ev);
    case 'duelTarget': {
      const target = Number(value);
      const wager = Math.min(d.wager, p.coins, player(state, target).coins);
      ev.push({ kind: 'duelSet', slot, target, wager });
      state.phase = { kind: 'duel', slot, target, wager };
      ev.push({ kind: 'turnEnd', slot });
      return;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Helpers for Game / tests

/** Choose the round's minigame from a pool (uses rng.board; recency rule). */
export function chooseMinigame(
  g: BoardGraph,
  state: BoardState,
  pool: readonly { id: string; formats: readonly MinigameFormat[] }[],
  format: MinigameFormat,
): string {
  return withRng(g, state, (ctx) => selectMinigame(ctx, state, pool, format));
}

/** Debug: force the next die face. */
export function forceNextRoll(state: BoardState, face: number): void {
  state.debugNextRoll = face;
}
