import { describe, it, expect } from 'vitest';
import { fixture, makeBoard, loop, kinds, makeCfg } from '../helpers';
import { damage, addCoins, giveItem, lastPlace, isLastRounds } from '../../src/board/BoardState';
import { Rng } from '../../src/core/rng';
import type { SpaceType } from '../../src/board/types';

function landOn(type: SpaceType, extra: object = {}, setup?: (f: ReturnType<typeof fixture>) => void) {
  const f = fixture(makeBoard(loop(6, { s1: { type, ...extra } })));
  f.begin();
  setup?.(f);
  const ev = f.roll(1);
  return { f, ev, p: f.s.players[0]! };
}

describe('landing effects', () => {
  it('blue gives +3, red takes −3, clamped at 0', () => {
    expect(landOn('blue').p.coins).toBe(13);
    expect(landOn('red').p.coins).toBe(7);
    const { p } = landOn('red', {}, (f) => (f.s.players[0]!.coins = 1));
    expect(p.coins).toBe(0);
  });

  it('values double in the last 5 rounds', () => {
    const f = fixture(makeBoard(loop(6)));
    f.s.round = 6;
    f.begin();
    // begin() overwrote phase; recompute multiplier as beginRound would
    f.s.blueRedMultiplier = isLastRounds(f.s) ? 2 : 1;
    f.roll(1);
    expect(f.s.players[0]!.coins).toBe(16);
    expect(isLastRounds(f.s)).toBe(true);
  });

  it('marks colours: blue, red/hazard → red, others green', () => {
    expect(landOn('blue').p.colorMark).toBe('blue');
    expect(landOn('hazard').p.colorMark).toBe('red');
    expect(landOn('lucky').p.colorMark).toBe('green');
  });

  it('hazard dazes the player, who drops 5 coins on 3 nearby spaces', () => {
    const { p, ev } = landOn('hazard', {}, (f) => {
      f.s.players[0]!.coins = 21;
    });
    const dz = ev.find((e) => e.kind === 'dazed');
    expect(dz).toBeDefined();
    if (dz?.kind !== 'dazed') throw new Error();
    expect(dz.lost).toBe(5);
    expect(dz.scatter.map((s) => s.space)).toEqual(['s0', 's2', 's3']);
    expect(dz.scatter.map((s) => s.coins)).toEqual([2, 2, 1]);
    expect(p.coins).toBe(16);
  });

  it('item space gives an item, or loses it when slots are full', () => {
    expect(landOn('item').p.items.length).toBe(1);
    const { ev, p } = landOn('item', {}, (f) => (f.s.players[0]!.items = ['key', 'key', 'key']));
    expect(kinds(ev)).toContain('itemLost');
    expect(p.items.length).toBe(3);
  });

  it('lucky space always resolves to one of its outcomes', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const f = fixture(makeBoard(loop(6, { s1: { type: 'lucky' } })), makeCfg(4, seed));
      f.begin();
      const ev = f.roll(1);
      const l = ev.find((e) => e.kind === 'lucky');
      if (l?.kind !== 'lucky') throw new Error('no lucky event');
      seen.add(l.outcome);
      const p = f.s.players[0]!;
      if (l.outcome === 'coins5') expect(p.coins).toBe(15);
      if (l.outcome === 'coins10') expect(p.coins).toBe(20);
      if (l.outcome === 'item') expect(p.items.length).toBe(1);
      if (l.outcome === 'swap') expect(p.space).toBe('s0');
    }
    expect(seen.size).toBe(4);
  });

  it('chance space applies a roulette between two players', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 80; seed++) {
      const f = fixture(makeBoard(loop(6, { s1: { type: 'chance' } })), makeCfg(4, seed));
      f.begin();
      f.s.players.forEach((p, i) => {
        p.coins = 10 + i * 5;
        p.stars = i;
      });
      const ev = f.roll(1);
      const c = ev.find((e) => e.kind === 'chance');
      if (c?.kind !== 'chance') throw new Error('no chance event');
      seen.add(c.outcome);
      expect(c.a).not.toBe(c.b);
      const total = f.s.players.reduce((a, p) => a + p.coins, 0);
      expect(total).toBe(10 + 15 + 20 + 25);
      expect(f.s.players[0]!.stats.eventLandings).toBe(1);
    }
    expect(seen.size).toBe(3);
  });

  it('duel space asks for a target and runs a duel after the turn', () => {
    const { f } = landOn('duel');
    expect(f.s.phase).toMatchObject({ kind: 'decision', decision: { kind: 'duelTarget', candidates: [1, 2, 3] } });
    const ev = f.run({ kind: 'answer', value: 2 });
    expect(ev.find((e) => e.kind === 'duelSet')).toMatchObject({ target: 2, wager: 10 });
    expect(f.s.phase).toMatchObject({ kind: 'duel', slot: 0, target: 2, wager: 10 });
    f.run({ kind: 'minigameResult', result: { placements: [[2], [0]], winners: [2] } });
    expect(f.s.players[2]!.coins).toBe(20);
    expect(f.s.players[0]!.coins).toBe(0);
    expect(f.s.phase).toMatchObject({ kind: 'preRoll', slot: 1 });
  });

  it('helpers clamp and cap', () => {
    const f = fixture(makeBoard(loop(4)));
    const ev: never[] = [];
    addCoins(f.s, 0, 5000, 't', ev);
    expect(f.s.players[0]!.coins).toBe(999);
    expect(giveItem(f.s, 0, 'key', 'shop', ev)).toBe(true);
    f.s.players[0]!.coins = 3;
    damage({ g: f.g, rng: new Rng(1) }, f.s, 0, 't', ev);
    expect(f.s.players[0]!.coins).toBe(0);
    f.s.players[3]!.coins = 0;
    expect(lastPlace(f.s)).toBe(3);
  });
});
