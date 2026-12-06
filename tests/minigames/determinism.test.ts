/** Same seed + same CPU inputs ⇒ identical final logic state, for every minigame (TDD §6.5). */
import { describe, it, expect } from 'vitest';
import { runCpus } from './harness';
import { Rng } from '../../src/core/rng';
import type { Difficulty } from '../../src/board/types';
import type { PlayerInput } from '../../src/core/input-types';
import { createCoinShower, stepCoinShower } from '../../src/minigames/coin-shower/logic';
import { coinShowerCpu } from '../../src/minigames/coin-shower/cpu';
import { createSpike, stepSpike } from '../../src/minigames/spike-floor-frenzy/logic';
import { spikeCpu } from '../../src/minigames/spike-floor-frenzy/cpu';
import { createSaw, stepSaw } from '../../src/minigames/saw-hop/logic';
import { sawCpu } from '../../src/minigames/saw-hop/cpu';
import { createBlockBop, stepBlockBop } from '../../src/minigames/block-bop/logic';
import { blockBopCpu } from '../../src/minigames/block-bop/cpu';
import { createFruit, stepFruit } from '../../src/minigames/fruit-match/logic';
import { fruitCpu } from '../../src/minigames/fruit-match/cpu';
import { createCannon, stepCannon } from '../../src/minigames/cannon-crossfire/logic';
import { cannonCpu } from '../../src/minigames/cannon-crossfire/cpu';
import { createKey, stepKey } from '../../src/minigames/key-keeper/logic';
import { keyCpu } from '../../src/minigames/key-keeper/cpu';
import { createCrab, stepCrab } from '../../src/minigames/crab-stampede/logic';
import { crabCpu } from '../../src/minigames/crab-stampede/cpu';
import { createBridge, stepBridge } from '../../src/minigames/bridge-builders/logic';
import { bridgeCpu } from '../../src/minigames/bridge-builders/cpu';
import { createBrawl, stepBrawl } from '../../src/minigames/bounce-brawl/logic';
import { brawlCpu } from '../../src/minigames/bounce-brawl/cpu';
import { createTileDrop, stepTileDrop } from '../../src/minigames/tile-drop/logic';
import { tileDropCpu } from '../../src/minigames/tile-drop/cpu';
import { createDash, stepDash } from '../../src/minigames/obstacle-dash/logic';
import { dashCpu } from '../../src/minigames/obstacle-dash/cpu';

interface Case<S> {
  make: (seed: number) => S;
  step: (s: S, i: PlayerInput[], r: Rng, dt: number) => void;
  policy: (s: S, slot: number, d: Difficulty, r: Rng) => PlayerInput;
  done: (s: S) => boolean;
}
const c = <S,>(x: Case<S>) => x as unknown as Case<unknown>;
/** every game, for a slot list and its two teams (smaller side first) */
function cases(SLOTS: number[], few: number[], even: [number[], number[]]): Record<string, Case<unknown>> {
  const many = SLOTS.filter((x) => !few.includes(x));
  return {
    'coin-shower': c({ make: () => createCoinShower(SLOTS), step: stepCoinShower, policy: coinShowerCpu, done: (s) => s.finished }),
    'spike-floor-frenzy': c({ make: () => createSpike(SLOTS), step: stepSpike, policy: spikeCpu, done: (s) => s.finished }),
    'saw-hop': c({ make: (seed) => createSaw(SLOTS, new Rng(seed)), step: stepSaw, policy: sawCpu, done: (s) => s.finished }),
    'block-bop': c({ make: (seed) => createBlockBop(SLOTS, new Rng(seed)), step: stepBlockBop, policy: blockBopCpu, done: (s) => s.finished }),
    'fruit-match': c({ make: (seed) => createFruit(SLOTS, new Rng(seed)), step: stepFruit, policy: fruitCpu, done: (s) => s.finished }),
    'cannon-crossfire': c({ make: () => createCannon(SLOTS, few), step: stepCannon, policy: cannonCpu, done: (s) => s.finished }),
    'key-keeper': c({ make: () => createKey(SLOTS, few), step: stepKey, policy: keyCpu, done: (s) => s.finished }),
    'crab-stampede': c({ make: () => createCrab(SLOTS, even), step: stepCrab, policy: crabCpu, done: (s) => s.finished }),
    'bridge-builders': c({ make: () => createBridge(SLOTS, even), step: stepBridge, policy: bridgeCpu, done: (s) => s.finished }),
    'bounce-brawl': c({ make: () => createBrawl(SLOTS), step: stepBrawl, policy: brawlCpu, done: (s) => s.finished }),
    'bounce-brawl (teams)': c({ make: () => createBrawl(SLOTS, [few, many]), step: stepBrawl, policy: brawlCpu, done: (s) => s.finished }),
    'tile-drop': c({ make: () => createTileDrop(SLOTS), step: stepTileDrop, policy: tileDropCpu, done: (s) => s.finished }),
    'obstacle-dash': c({ make: () => createDash(SLOTS), step: stepDash, policy: dashCpu, done: (s) => s.finished }),
  };
}

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard', 'normal', 'hard', 'easy', 'normal', 'hard'];

for (const [label, SLOTS, few, even] of [
  ['4 players', [0, 1, 2, 3], [0], [[0, 1], [2, 3]]],
  ['8 players', [0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2], [[0, 1, 2, 3], [4, 5, 6, 7]]],
] as [string, number[], number[], [number[], number[]]][]) {
  describe(`minigame determinism, ${label}`, () => {
    for (const [id, k] of Object.entries(cases(SLOTS, few, even))) {
      it(id, () => {
        const run = () =>
          runCpus({ state: k.make(11), slots: SLOTS, difficulty: DIFFS.slice(0, SLOTS.length), seed: 11, step: k.step, policy: k.policy, finished: k.done, maxTicks: 60 * 90 });
        const a = run();
        const b = run();
        expect(a.ticks).toBe(b.ticks);
        expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
      }, 60000);
    }
  });
}
