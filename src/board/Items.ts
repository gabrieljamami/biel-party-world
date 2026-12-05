/** Items (TDD §7.6). Used in preRoll only, one per turn. Pure. */
import { BALANCE, type ItemId } from '../config/balance';
import type { BoardState, GameEvent } from './types';
import { player, type RulesCtx } from './BoardState';
import { predecessor } from './Pathing';

export interface ItemDef {
  id: ItemId;
  canUse(state: BoardState, slot: number): boolean;
  use(ctx: RulesCtx, state: BoardState, slot: number, ev: GameEvent[]): void;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  double_die: {
    id: 'double_die',
    canUse: (s, slot) => !player(s, slot).status.doubleDie,
    use: (_c, s, slot) => {
      player(s, slot).status.doubleDie = true;
    },
  },
  thunder_dash: {
    id: 'thunder_dash',
    canUse: () => true,
    use: (_c, s, slot) => {
      player(s, slot).status.thunderBonus += BALANCE.thunderBonus;
    },
  },
  key: {
    id: 'key',
    // passive: consumed automatically at a Key Door
    canUse: () => false,
    use: () => {},
  },
  gem_warp: {
    id: 'gem_warp',
    canUse: (s) => s.players.length > 1,
    use: (ctx, s, slot, ev) => {
      const others = s.players.filter((p) => p.slot !== slot).map((p) => p.slot);
      const t = ctx.rng.pick(others);
      const a = player(s, slot);
      const b = player(s, t);
      const sa = a.space;
      const sb = b.space;
      a.space = sb;
      b.space = sa;
      ev.push({ kind: 'teleport', slot, from: sa, to: sb, via: 'gem' });
      ev.push({ kind: 'teleport', slot: t, from: sb, to: sa, via: 'gem' });
    },
  },
  star_compass: {
    id: 'star_compass',
    canUse: () => true,
    use: (ctx, s, slot, ev) => {
      const p = player(s, slot);
      const to = predecessor(ctx.g, s.starSpace);
      const from = p.space;
      p.space = to;
      ev.push({ kind: 'teleport', slot, from, to, via: 'compass' });
    },
  },
};

export function rollItem(ctx: RulesCtx): ItemId {
  return ctx.rng.weighted(BALANCE.itemTable);
}
