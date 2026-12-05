import { describe, it, expect } from 'vitest';
import { fixture, makeBoard, loop } from '../helpers';
import { payoutDeltas, formatFromMarks, finalRanking, standings, awardBonusStars, selectMinigame } from '../../src/board/Scoring';
import { chooseMinigame, apply } from '../../src/board/BoardRules';
import { Rng } from '../../src/core/rng';
import { hashState, cloneState } from '../../src/board/BoardState';

describe('round end and minigames', () => {
  it('format comes from colour counts', () => {
    expect(formatFromMarks(['blue', 'blue', 'blue', 'blue']).format).toBe('ffa');
    expect(formatFromMarks(['red', 'red', 'red', 'red']).format).toBe('ffa');
    expect(formatFromMarks(['blue', 'red', 'blue', 'red'])).toEqual({ format: '2v2', teams: [[0, 2], [1, 3]] });
    expect(formatFromMarks(['red', 'blue', 'blue', 'blue'])).toEqual({ format: '1v3', teams: [[0], [1, 2, 3]] });
    expect(formatFromMarks(['red', 'red', 'blue', 'red'])).toEqual({ format: '1v3', teams: [[2], [0, 1, 3]] });
  });

  it('green marks are reassigned to blue or red at round end', () => {
    const f = fixture(makeBoard(loop(10, { s1: { type: 'lucky' } })));
    f.begin();
    for (let i = 0; i < 4; i++) {
      f.roll(i === 0 ? 1 : 2);
      f.run({ kind: 'continue' });
    }
    const ph = f.s.phase;
    expect(ph.kind).toBe('roundEnd');
    expect(['blue', 'red']).toContain(f.s.players[0]!.colorMark);
  });

  it('payouts: FFA ties share the higher reward; teams +10; duel moves the wager', () => {
    const f = fixture(makeBoard(loop(4)));
    expect(payoutDeltas(f.s, 'ffa', { placements: [[2], [0, 3], [1]], winners: [2] })).toEqual([5, 0, 10, 5]);
    expect(payoutDeltas(f.s, '2v2', { placements: [[0, 1], [2, 3]], winners: [0, 1] })).toEqual([10, 10, 0, 0]);
    expect(payoutDeltas(f.s, 'duel', { placements: [[1], [3]], winners: [1] }, 7)).toEqual([0, 7, 0, -7]);
    expect(payoutDeltas(f.s, 'duel', { placements: [[1, 3]], winners: [] }, 7)).toEqual([0, 0, 0, 0]);
  });

  it('minigame result advances to the next round and tracks minigame coins', () => {
    const f = fixture(makeBoard(loop(10)));
    f.begin();
    for (let i = 0; i < 4; i++) {
      f.roll(1);
      f.run({ kind: 'continue' });
    }
    f.run({ kind: 'minigameResult', result: { placements: [[1], [0], [2], [3]], winners: [1] } });
    expect(f.s.players[1]!.stats.minigameCoins).toBe(10);
    expect(f.s.players[1]!.stats.minigameWins).toBe(1);
    expect(f.s.round).toBe(2);
    expect(f.s.phase.kind).toBe('preRoll');
  });

  it('the last 5 rounds double blue/red values (no twist wheel)', () => {
    const f = fixture(makeBoard(loop(10)));
    f.begin();
    f.s.round = 5;
    for (let i = 0; i < 4; i++) {
      f.roll(1);
      f.run({ kind: 'continue' });
    }
    const ev = f.run({ kind: 'minigameResult', result: { placements: [[0, 1, 2, 3]], winners: [] } });
    expect(ev.find((e) => e.kind === 'roundStart')).toMatchObject({ lastRounds: true });
    expect(f.s.blueRedMultiplier).toBe(2);
  });

  it('game over awards bonus stars (ties to all) and ranks players', () => {
    const f = fixture(makeBoard(loop(10)));
    f.begin();
    f.s.round = 10;
    f.s.players[0]!.stats.minigameCoins = 30;
    f.s.players[1]!.stats.eventLandings = 2;
    f.s.players[2]!.stats.eventLandings = 2;
    for (let i = 0; i < 4; i++) {
      f.roll(1);
      f.run({ kind: 'continue' });
    }
    const ev = f.run({ kind: 'minigameResult', result: { placements: [[3], [0], [1], [2]], winners: [3] } });
    const bonus = ev.filter((e) => e.kind === 'bonusStar');
    expect(bonus.length).toBe(3);
    expect(bonus[2]).toMatchObject({ bonus: 'event', slots: [1, 2] });
    expect(f.s.phase.kind).toBe('gameOver');
    expect(f.s.players[1]!.stars).toBeGreaterThanOrEqual(1);
  });

  it('final ranking: stars, then coins, then a roll-off', () => {
    const f = fixture(makeBoard(loop(4)));
    f.s.players.forEach((p) => {
      p.stars = 1;
      p.coins = 10;
    });
    f.s.players[2]!.stars = 3;
    const { ranking, rollOff } = finalRanking(f.s, new Rng(4));
    expect(ranking[0]).toBe(2);
    expect(rollOff).not.toBeNull();
    f.s.players.forEach((p, i) => (p.coins = i));
    const r2 = finalRanking(f.s, new Rng(4));
    expect(r2.rollOff).toBeNull();
    expect(r2.ranking).toEqual([2, 3, 1, 0]);
    expect(standings(f.s)).toEqual([2, 3, 1, 0]);
    const ev: never[] = [];
    f.s.players.forEach((p) => (p.stats = { ...p.stats, minigameCoins: 0, maxCoins: 0, eventLandings: 0 }));
    awardBonusStars(f.s, ev);
    expect(f.s.players[0]!.stars).toBe(1); // nobody earned anything: no bonus
  });

  it('minigame selection plays every game once before repeating', () => {
    const f = fixture(makeBoard(loop(4)));
    const pool = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, formats: ['ffa' as const] }));
    const picked: string[] = [];
    for (let i = 0; i < 15; i++) picked.push(chooseMinigame(f.g, f.s, pool, 'ffa'));
    // each block of 5 is a full cycle; no back-to-back repeat across cycles
    for (let c = 0; c < 3; c++) expect(new Set(picked.slice(c * 5, c * 5 + 5)).size).toBe(5);
    for (let i = 1; i < picked.length; i++) expect(picked[i]).not.toBe(picked[i - 1]);
    // a format with a smaller pool restarts only its own cycle
    const mixed = [...pool, { id: 'x', formats: ['1v3' as const] }, { id: 'y', formats: ['1v3' as const] }];
    f.s.recentMinigames = ['a', 'b'];
    const ctx = { g: f.g, rng: new Rng(1) };
    const p1 = selectMinigame(ctx, f.s, mixed, '1v3');
    const p2 = selectMinigame(ctx, f.s, mixed, '1v3');
    expect(new Set([p1, p2])).toEqual(new Set(['x', 'y']));
    const p3 = selectMinigame(ctx, f.s, mixed, '1v3');
    expect(p3).not.toBe(p2);
    expect(f.s.recentMinigames).toEqual(['a', 'b', p3]);
    const small = [{ id: 'x', formats: ['duel' as const] }];
    expect(selectMinigame(ctx, f.s, small, 'duel')).toBe('x');
    expect(selectMinigame(ctx, f.s, small, 'duel')).toBe('x');
    expect(() => selectMinigame(ctx, f.s, small, '2v2')).toThrow();
  });

  it('start rolls a d10 for turn order', () => {
    const f = fixture(makeBoard(loop(4)));
    const ev = apply(f.g, f.s, { kind: 'continue' });
    const to = ev.find((e) => e.kind === 'turnOrder');
    if (to?.kind !== 'turnOrder') throw new Error();
    const sorted = to.order.map((s) => to.rolls[s]!);
    expect(sorted).toEqual(sorted.slice().sort((a, b) => b - a));
    expect(f.s.phase).toMatchObject({ kind: 'preRoll', slot: to.order[0] });
    expect(hashState(cloneState(f.s))).toBe(hashState(f.s));
  });
});
