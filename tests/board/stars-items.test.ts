import { describe, it, expect } from 'vitest';
import { fixture, makeBoard, loop, kinds } from '../helpers';
import { legalCommands } from '../../src/board/BoardRules';

function starBoard() {
  return makeBoard(loop(8, { s2: { type: 'passing:star' }, s5: { type: 'passing:star' } }), { starSpots: ['s2', 's5'] });
}

describe('star tower', () => {
  it('offers the star when passing with enough coins; buying relocates it', () => {
    const f = fixture(starBoard());
    f.begin();
    f.s.starSpace = 's2';
    f.s.players[0]!.coins = 25;
    f.roll(3);
    expect(f.s.phase).toMatchObject({ kind: 'decision', decision: { kind: 'buyStar', price: 20 }, resume: { remaining: 2 } });
    const ev = f.run({ kind: 'answer', value: true });
    expect(ev.find((e) => e.kind === 'starBought')).toMatchObject({ space: 's2', newStarSpace: 's5' });
    const p = f.s.players[0]!;
    expect(p.stars).toBe(1);
    expect(p.coins).toBe(5 + 3);
    expect(p.space).toBe('s4');
    expect(f.s.starSpace).toBe('s5');
  });

  it('declining keeps walking; no offer without coins or on an inactive spot', () => {
    const f = fixture(starBoard());
    f.begin();
    f.s.starSpace = 's2';
    f.s.players[0]!.coins = 25;
    f.roll(2);
    f.run({ kind: 'answer', value: false });
    expect(f.s.players[0]!.stars).toBe(0);
    expect(f.s.players[0]!.space).toBe('s3');
    f.run({ kind: 'continue' });
    f.roll(3); // player 1 has 10 coins
    expect(f.s.phase.kind).toBe('turnEnd');
    f.run({ kind: 'continue' });
    f.s.starSpace = 's5';
    f.s.players[2]!.coins = 50;
    f.roll(2);
    expect(f.s.phase.kind).toBe('turnEnd');
  });
});

describe('shop', () => {
  it('lets the player buy one affordable item', () => {
    const f = fixture(makeBoard(loop(6, { s1: { type: 'passing:shop' } })));
    f.begin();
    f.s.players[0]!.coins = 9;
    f.roll(2);
    expect(f.s.phase).toMatchObject({ kind: 'decision', decision: { kind: 'shop' } });
    const answers = legalCommands(f.g, f.s).map((c) => (c.kind === 'answer' ? c.value : null));
    expect(answers).toEqual(['', 'double_die', 'thunder_dash']);
    f.run({ kind: 'answer', value: 'thunder_dash' });
    expect(f.s.players[0]!.items).toEqual(['thunder_dash']);
    expect(f.s.players[0]!.coins).toBe(4 + 3);
    expect(f.s.players[0]!.space).toBe('s3');
  });

  it('skips the shop with full slots or no money', () => {
    const f = fixture(makeBoard(loop(6, { s1: { type: 'passing:shop' } })));
    f.begin();
    f.s.players[0]!.items = ['key', 'key', 'key'];
    f.roll(1);
    expect(f.s.phase.kind).toBe('turnEnd');
  });
});

describe('items', () => {
  it('double die rolls two dice; thunder dash adds 3; one item per turn', () => {
    const f = fixture(makeBoard(loop(20)));
    f.begin();
    f.s.players[0]!.items = ['double_die', 'thunder_dash'];
    f.run({ kind: 'useItem', item: 'double_die' });
    expect(legalCommands(f.g, f.s)).toEqual([{ kind: 'roll' }]);
    const ev = f.roll(4);
    const r = ev.find((e) => e.kind === 'roll');
    if (r?.kind !== 'roll') throw new Error();
    expect(r.faces.length).toBe(2);
    expect(f.s.players[0]!.space).toBe(`s${r.total}`);
    f.run({ kind: 'continue' });
    f.s.players[1]!.items = ['thunder_dash'];
    f.run({ kind: 'useItem', item: 'thunder_dash' });
    f.roll(2);
    expect(f.s.players[1]!.space).toBe('s5');
  });

  it('key is passive', () => {
    const f = fixture(makeBoard(loop(6)));
    f.begin();
    f.s.players[0]!.items = ['key'];
    expect(legalCommands(f.g, f.s)).toEqual([{ kind: 'roll' }]);
  });

  it('gem warp swaps with another player; star compass warps before the star', () => {
    const f = fixture(makeBoard(loop(8, { s5: { type: 'passing:star' } }), { starSpots: ['s5'] }));
    f.begin();
    f.s.players.forEach((p, i) => (p.space = `s${i}`));
    f.s.players[0]!.items = ['gem_warp'];
    const ev = f.run({ kind: 'useItem', item: 'gem_warp' });
    const tp = ev.filter((e) => e.kind === 'teleport');
    expect(tp.length).toBe(2);
    expect(f.s.players[0]!.space).not.toBe('s0');
    f.roll(1);
    f.run({ kind: 'continue' });
    f.s.starSpace = 's5';
    f.s.players[1]!.items = ['star_compass'];
    f.run({ kind: 'useItem', item: 'star_compass' });
    expect(f.s.players[1]!.space).toBe('s4');
    expect(kinds(f.s.log)).toContain('itemUsed');
  });
});
