/** Board events (TDD §7.7). Each returns events and optionally a Decision. Pure. */
import { BALANCE } from '../config/balance';
import type { BoardState, ChestContent, Decision, EventId, GameEvent } from './types';
import { addCoins, damage, player, type RulesCtx } from './BoardState';
import { space, spacesInZone } from './Pathing';

export interface EventOutcome {
  decision?: Decision;
}

function linkPartner(ctx: RulesCtx, from: string, prefix: string): string | null {
  for (const [name, pair] of Object.entries(ctx.g.def.links)) {
    if (!name.startsWith(prefix)) continue;
    if (pair[0] === from) return pair[1];
    if (pair[1] === from) return pair[0];
  }
  return null;
}

export function runEvent(ctx: RulesCtx, state: BoardState, slot: number, id: EventId, ev: GameEvent[]): EventOutcome {
  const p = player(state, slot);
  const here = p.space;
  ev.push({ kind: 'eventStart', slot, event: id, space: here });
  switch (id) {
    case 'lever_a': {
      const v = !state.flags.lever_a;
      state.flags.lever_a = v;
      ev.push({ kind: 'flag', flag: 'lever_a', value: v, slot });
      return {};
    }
    case 'cannon_launch': {
      const zone = space(ctx.g, here).zone;
      const zones = (['meadow', 'mesa', 'castle', 'sky'] as const).filter((z) => z !== zone);
      const targets = zones.flatMap((z) => spacesInZone(ctx.g, z));
      if (!targets.length) return {};
      const to = ctx.rng.pick(targets);
      p.space = to;
      ev.push({ kind: 'teleport', slot, from: here, to, via: 'cannon' });
      return {};
    }
    case 'bouncer_up':
    case 'pipe_tunnel': {
      const to = linkPartner(ctx, here, id === 'pipe_tunnel' ? 'pipe' : 'bouncer');
      if (!to) return {};
      p.space = to;
      ev.push({ kind: 'teleport', slot, from: here, to, via: id === 'pipe_tunnel' ? 'pipe' : 'bouncer' });
      return {};
    }
    case 'bridge_toll': {
      if (p.coins < BALANCE.bridgeToll) {
        tollRefused(state, slot, ev);
        return {};
      }
      return { decision: { kind: 'bridgeToll', price: BALANCE.bridgeToll } };
    }
    case 'crusher_block': {
      const victims = state.players.filter((q) => q.space === here).map((q) => q.slot);
      ev.push({ kind: 'crusher', slot, space: here, victims });
      for (const v of victims) damage(ctx, state, v, 'crusher', ev);
      return {};
    }
    case 'treasure_chest': {
      // contents are shuffled BEFORE the pick so it can't be gamed
      state.pendingChest = ctx.rng.shuffle(BALANCE.chestContents) as ChestContent[];
      return { decision: { kind: 'chestPick', count: 3 } };
    }
  }
}

/** Refusing the toll sends the player back to the space they came from. */
export function tollRefused(state: BoardState, slot: number, ev: GameEvent[]): void {
  const p = player(state, slot);
  ev.push({ kind: 'toll', slot, paid: false, price: BALANCE.bridgeToll });
  const back = p.status.prevSpace;
  if (back && back !== p.space) {
    const from = p.space;
    p.space = back;
    ev.push({ kind: 'teleport', slot, from, to: back, via: 'back' });
  }
}

export function tollPaid(state: BoardState, slot: number, ev: GameEvent[]): void {
  ev.push({ kind: 'toll', slot, paid: true, price: BALANCE.bridgeToll });
  addCoins(state, slot, -BALANCE.bridgeToll, 'toll', ev);
}

export function openChest(ctx: RulesCtx, state: BoardState, slot: number, pick: number, ev: GameEvent[]): void {
  const contents = state.pendingChest ?? ['coins10', 'coins1', 'bomb'];
  state.pendingChest = null;
  const got = contents[pick]!;
  ev.push({ kind: 'chestOpened', slot, pick, contents });
  if (got === 'coins10') addCoins(state, slot, 10, 'chest', ev);
  else if (got === 'coins1') addCoins(state, slot, 1, 'chest', ev);
  else damage(ctx, state, slot, 'bomb', ev);
}
