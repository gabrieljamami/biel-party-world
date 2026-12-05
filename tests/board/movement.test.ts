import { describe, it, expect } from 'vitest';
import { fixture, makeBoard, loop, kinds } from '../helpers';
import { IllegalCommand, legalCommands } from '../../src/board/BoardRules';
import { distance, enabledNext, nearestLanding, predecessor, walkPaths, doorFlag, flagOk, spacesInZone, space } from '../../src/board/Pathing';

describe('movement', () => {
  it('moves one space per pip and lands', () => {
    const f = fixture(makeBoard(loop(8)));
    f.begin();
    const ev = f.roll(3);
    expect(ev.filter((e) => e.kind === 'hop').length).toBe(3);
    expect(f.s.players[0]!.space).toBe('s3');
    expect(kinds(ev)).toContain('landed');
    expect(f.s.phase.kind).toBe('turnEnd');
    expect(f.s.players[0]!.stats.spacesMoved).toBe(3);
  });

  it('passing spaces do not consume a step and a walk never ends on one', () => {
    const f = fixture(makeBoard(loop(8, { s2: { type: 'passing:shop' } })));
    f.begin();
    f.s.players[0]!.coins = 0; // cannot afford the shop: no decision
    f.roll(2);
    expect(f.s.players[0]!.space).toBe('s3');
  });

  it('a roll of 0 lands on the current space again', () => {
    const f = fixture(makeBoard(loop(4)));
    f.begin();
    const ev = f.roll(0);
    expect(f.s.players[0]!.space).toBe('s0');
    expect(ev.find((e) => e.kind === 'coins')).toMatchObject({ delta: 3, reason: 'blue' });
  });

  it('stops at junctions with a decision and resumes after the answer', () => {
    const f = fixture(
      makeBoard([
        { id: 'a', next: ['b'] },
        { id: 'b', next: ['c', 'x'] },
        { id: 'c', next: ['d'] },
        { id: 'd', next: ['a'] },
        { id: 'x', next: ['y'] },
        { id: 'y', next: ['a'] },
      ]),
    );
    f.begin();
    f.roll(3);
    expect(f.s.phase).toMatchObject({ kind: 'decision', decision: { kind: 'junction', options: ['c', 'x'] }, resume: { remaining: 2 } });
    expect(() => f.run({ kind: 'answer', value: 'zzz' })).toThrow(IllegalCommand);
    f.run({ kind: 'answer', value: 'x' });
    expect(f.s.players[0]!.space).toBe('y');
    expect(f.s.phase.kind).toBe('turnEnd');
  });

  it('collects coin piles while walking', () => {
    const f = fixture(makeBoard(loop(6)));
    f.begin();
    f.s.coinPiles.s1 = 7;
    const ev = f.roll(2);
    expect(ev.find((e) => e.kind === 'pileCollected')).toMatchObject({ space: 's1', coins: 7 });
    expect(f.s.coinPiles.s1).toBeUndefined();
    expect(f.s.players[0]!.coins).toBe(10 + 7 + 3);
  });

  it('lever edge flags pick the enabled branch', () => {
    const def = makeBoard([
      { id: 'a', next: ['b', 'c'], edgeFlags: { b: '!lever_a', c: 'lever_a' } },
      { id: 'b', next: ['a'] },
      { id: 'c', next: ['a'] },
    ]);
    const f = fixture(def);
    f.begin();
    expect(enabledNext(f.g, 'a', f.s.flags, false)).toEqual(['b']);
    f.s.flags.lever_a = true;
    expect(enabledNext(f.g, 'a', f.s.flags, false)).toEqual(['c']);
    f.roll(1);
    expect(f.s.players[0]!.space).toBe('c');
    expect(flagOk(undefined, {})).toBe(true);
  });

  it('a closed Key Door is only an option with a Key, which opens it and is consumed', () => {
    const def = makeBoard([
      { id: 'a', next: ['b', 'door'] },
      { id: 'b', next: ['a'] },
      { id: 'door', type: 'passing:door', next: ['sc'] },
      { id: 'sc', next: ['a'] },
    ]);
    const f = fixture(def);
    f.begin();
    f.roll(1);
    expect(f.s.players[0]!.space).toBe('b'); // no key: only one option, no decision
    f.run({ kind: 'continue' });
    // player 1 has a key
    f.s.players[1]!.items = ['key'];
    f.roll(1);
    expect(f.s.phase).toMatchObject({ kind: 'decision', decision: { kind: 'junction' } });
    const ev = f.run({ kind: 'answer', value: 'door' });
    expect(kinds(ev)).toContain('doorOpened');
    expect(f.s.flags[doorFlag('door')]).toBe(true);
    expect(f.s.players[1]!.items).toEqual([]);
    expect(f.s.players[1]!.space).toBe('sc');
    // door stays open for everyone
    expect(enabledNext(f.g, 'a', f.s.flags, false)).toEqual(['b', 'door']);
  });

  it('precomputes landing distances (passing spaces cost 0)', () => {
    const f = fixture(makeBoard(loop(6, { s2: { type: 'passing:star' } })));
    expect(distance(f.g, 's0', 's3')).toBe(2);
    expect(distance(f.g, 's0', 's2')).toBe(1);
    expect(distance(f.g, 's0', 'nope')).toBe(Infinity);
    expect(predecessor(f.g, 's3')).toBe('s2');
    expect(predecessor(f.g, 's1')).toBe('s0');
    expect(nearestLanding(f.g, 's0', 3)).toEqual(['s1', 's5', 's4']);
    expect(walkPaths(f.g, 's0', 2, {}, false)).toEqual([['s1', 's2', 's3']]);
    expect(spacesInZone(f.g, 'meadow').length).toBe(5);
    expect(() => space(f.g, 'nope')).toThrow();
  });

  it('rejects illegal commands', () => {
    const f = fixture(makeBoard(loop(4)));
    expect(() => f.run({ kind: 'roll' })).toThrow(IllegalCommand);
    f.begin();
    expect(() => f.run({ kind: 'stopDie' })).toThrow(IllegalCommand);
    expect(() => f.run({ kind: 'useItem', item: 'double_die' })).toThrow(IllegalCommand);
    expect(legalCommands(f.g, f.s)).toEqual([{ kind: 'roll' }]);
  });

  it('turns rotate through the order and the round ends with a format', () => {
    const f = fixture(makeBoard(loop(10)));
    f.begin();
    for (let i = 0; i < 4; i++) {
      f.roll(1);
      f.run({ kind: 'continue' });
    }
    expect(f.s.phase.kind).toBe('roundEnd');
    // everyone landed on blue → FFA
    expect(f.s.phase).toMatchObject({ kind: 'roundEnd', format: 'ffa' });
  });
});
