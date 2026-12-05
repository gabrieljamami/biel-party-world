import { describe, it, expect } from 'vitest';
import def from '../../src/boards/sunny-isles.json';
import type { BoardDef } from '../../src/board/types';
import { runHeadlessMatch, defaultConfig } from '../../src/sim/headless';
import { hashState } from '../../src/board/BoardState';

describe('determinism', () => {
  it('same seed ⇒ same final state; different seed ⇒ different', () => {
    const a = runHeadlessMatch(def as unknown as BoardDef, defaultConfig(1234, 'normal'));
    const b = runHeadlessMatch(def as unknown as BoardDef, defaultConfig(1234, 'normal'));
    const c = runHeadlessMatch(def as unknown as BoardDef, defaultConfig(1235, 'normal'));
    expect(a.state.phase.kind).toBe('gameOver');
    expect(hashState(a.state)).toBe(hashState(b.state));
    expect(hashState(a.state)).not.toBe(hashState(c.state));
  });

  it('every difficulty finishes a match', () => {
    for (const d of ['easy', 'hard'] as const) {
      const r = runHeadlessMatch(def as unknown as BoardDef, defaultConfig(7, d, 5));
      expect(r.state.phase.kind).toBe('gameOver');
      expect(r.minigames.length).toBe(5);
    }
  });
});
