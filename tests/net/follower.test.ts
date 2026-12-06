/**
 * Online followers re-simulate the host's game: the board from its commands, minigames from its
 * per-step inputs. Everything crosses JSON, as on the wire.
 */
import { describe, it, expect } from 'vitest';
import def from '../../src/boards/sunny-isles.json';
import type { BoardDef, BoardState, Command, MatchConfig, MinigameFormat } from '../../src/board/types';
import { buildGraph } from '../../src/board/Pathing';
import { createMatch, hashState } from '../../src/board/BoardState';
import { apply, chooseMinigame } from '../../src/board/BoardRules';
import { decide } from '../../src/players/ai/BoardAI';
import { createStreams, Rng } from '../../src/core/rng';
import { DEFAULT_SIM_POOL, defaultConfig, skillSimulate } from '../../src/sim/headless';
import { packInput, unpackInput, type PackedInput } from '../../src/net/inputPack';
import { overwrite, stateHash } from '../../src/net/stateSync';
import { CpuDriver, ViewHistory } from '../../src/minigames/kit/CpuDriver';
import type { PlayerInput } from '../../src/core/input-types';
import type { Difficulty } from '../../src/board/types';
import { createTileDrop, stepTileDrop } from '../../src/minigames/tile-drop/logic';
import { tileDropCpu } from '../../src/minigames/tile-drop/cpu';
import { createDash, stepDash } from '../../src/minigames/obstacle-dash/logic';
import { dashCpu } from '../../src/minigames/obstacle-dash/cpu';
import { createFruit, stepFruit } from '../../src/minigames/fruit-match/logic';
import { fruitCpu } from '../../src/minigames/fruit-match/cpu';
import { createBrawl, stepBrawl } from '../../src/minigames/bounce-brawl/logic';
import { brawlCpu } from '../../src/minigames/bounce-brawl/cpu';
import { createCoinShower, stepCoinShower } from '../../src/minigames/coin-shower/logic';
import { coinShowerCpu } from '../../src/minigames/coin-shower/cpu';
import { createSpike, stepSpike } from '../../src/minigames/spike-floor-frenzy/logic';
import { spikeCpu } from '../../src/minigames/spike-floor-frenzy/cpu';
import { createSaw, stepSaw } from '../../src/minigames/saw-hop/logic';
import { sawCpu } from '../../src/minigames/saw-hop/cpu';
import { createBlockBop, stepBlockBop } from '../../src/minigames/block-bop/logic';
import { blockBopCpu } from '../../src/minigames/block-bop/cpu';
import { createCannon, stepCannon } from '../../src/minigames/cannon-crossfire/logic';
import { cannonCpu } from '../../src/minigames/cannon-crossfire/cpu';
import { createKey, stepKey } from '../../src/minigames/key-keeper/logic';
import { keyCpu } from '../../src/minigames/key-keeper/cpu';
import { createCrab, stepCrab } from '../../src/minigames/crab-stampede/logic';
import { crabCpu } from '../../src/minigames/crab-stampede/cpu';
import { createBridge, stepBridge } from '../../src/minigames/bridge-builders/logic';
import { bridgeCpu } from '../../src/minigames/bridge-builders/cpu';

const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

type HostMsg =
  | { t: 'cmd'; cmd: Command; hash: number }
  | { t: 'pick'; format: MinigameFormat }
  | { t: 'control'; slot: number; hash: number };

describe('board follower', () => {
  it('replays a whole match from the host commands with equal hashes', () => {
    const g = buildGraph(def as unknown as BoardDef);
    // slot 1 is a remote human (the host decides with the AI here) who leaves in round 3
    const cfg: MatchConfig = defaultConfig(4321, 'normal', 5, 6);
    cfg.players[1]!.control = 'human';
    const host = createMatch(g, wire(cfg));
    const streams = createStreams(cfg.seed);
    const log: HostMsg[] = [];
    let n = 0;
    while (host.phase.kind !== 'gameOver') {
      if (++n > 100000) throw new Error('no end');
      const ph = host.phase;
      let cmd: Command;
      if (ph.kind === 'roundEnd') {
        // the minigame pick advances the board rng: the follower repeats it (mgEnter.picked)
        const id = chooseMinigame(g, host, DEFAULT_SIM_POOL, ph.format);
        log.push({ t: 'pick', format: ph.format });
        const players = host.players.map((p) => ({ slot: p.slot, difficulty: p.difficulty, human: false }));
        cmd = {
          kind: 'minigameResult',
          result: skillSimulate(players, ph.format, streams.minigame(host.round, id), ph.teams),
        };
      } else if (ph.kind === 'duel') {
        const duelists = host.players
          .filter((p) => p.slot === ph.slot || p.slot === ph.target)
          .map((p) => ({ slot: p.slot, difficulty: p.difficulty, human: false }));
        cmd = {
          kind: 'minigameResult',
          result: skillSimulate(duelists, 'duel', streams.minigame(host.round * 100, 'duel'), [
            [ph.slot],
            [ph.target],
          ]),
        };
      } else {
        const slot = 'slot' in ph ? ph.slot : 0;
        cmd = decide(g, host, slot, 'normal', streams.cpu(slot));
      }
      apply(g, host, cmd);
      log.push(wire({ t: 'cmd', cmd, hash: hashState(host) }));
      if (host.round === 3 && host.players[1]!.control === 'human') {
        host.players[1]!.control = 'cpu';
        log.push({ t: 'control', slot: 1, hash: hashState(host) });
      }
    }

    const follower: BoardState = createMatch(g, wire(cfg));
    let checked = 0;
    for (const m of wire(log)) {
      if (m.t === 'pick') chooseMinigame(g, follower, DEFAULT_SIM_POOL, m.format);
      else if (m.t === 'control') {
        follower.players[m.slot]!.control = 'cpu';
        expect(hashState(follower)).toBe(m.hash);
      } else {
        apply(g, follower, m.cmd);
        expect(hashState(follower)).toBe(m.hash);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(follower.phase.kind).toBe('gameOver');
    expect(hashState(follower)).toBe(hashState(host));
  });
});

interface Case<S> {
  make: () => S;
  step: (s: S, i: PlayerInput[], r: Rng, dt: number) => void;
  policy: (s: S, slot: number, d: Difficulty, r: Rng) => PlayerInput;
  done: (s: S) => boolean;
}
const c = <S>(x: Case<S>) => x as unknown as Case<unknown>;

function cases(SLOTS: number[], few: number[], even: [number[], number[]]): Record<string, Case<unknown>> {
  return {
    'coin-shower': c({
      make: () => createCoinShower(SLOTS),
      step: stepCoinShower,
      policy: coinShowerCpu,
      done: (s) => s.finished,
    }),
    'spike-floor-frenzy': c({
      make: () => createSpike(SLOTS),
      step: stepSpike,
      policy: spikeCpu,
      done: (s) => s.finished,
    }),
    'saw-hop': c({
      make: () => createSaw(SLOTS, new Rng(5)),
      step: stepSaw,
      policy: sawCpu,
      done: (s) => s.finished,
    }),
    'block-bop': c({
      make: () => createBlockBop(SLOTS, new Rng(5)),
      step: stepBlockBop,
      policy: blockBopCpu,
      done: (s) => s.finished,
    }),
    'fruit-match': c({
      make: () => createFruit(SLOTS, new Rng(5)),
      step: stepFruit,
      policy: fruitCpu,
      done: (s) => s.finished,
    }),
    'cannon-crossfire': c({
      make: () => createCannon(SLOTS, few),
      step: stepCannon,
      policy: cannonCpu,
      done: (s) => s.finished,
    }),
    'key-keeper': c({
      make: () => createKey(SLOTS, few),
      step: stepKey,
      policy: keyCpu,
      done: (s) => s.finished,
    }),
    'crab-stampede': c({
      make: () => createCrab(SLOTS, even),
      step: stepCrab,
      policy: crabCpu,
      done: (s) => s.finished,
    }),
    'bridge-builders': c({
      make: () => createBridge(SLOTS, even),
      step: stepBridge,
      policy: bridgeCpu,
      done: (s) => s.finished,
    }),
    'bounce-brawl': c({
      make: () => createBrawl(SLOTS),
      step: stepBrawl,
      policy: brawlCpu,
      done: (s) => s.finished,
    }),
    'tile-drop': c({
      make: () => createTileDrop(SLOTS),
      step: stepTileDrop,
      policy: tileDropCpu,
      done: (s) => s.finished,
    }),
    'obstacle-dash': c({
      make: () => createDash(SLOTS),
      step: stepDash,
      policy: dashCpu,
      done: (s) => s.finished,
    }),
  };
}

for (const [label, SLOTS, few, even] of [
  [
    '4 players',
    [0, 1, 2, 3],
    [0],
    [
      [0, 1],
      [2, 3],
    ],
  ],
  [
    '8 players',
    [0, 1, 2, 3, 4, 5, 6, 7],
    [0, 1, 2],
    [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
    ],
  ],
] as [string, number[], number[], [number[], number[]]][]) {
  describe(`minigame follower, ${label}`, () => {
    for (const [id, k] of Object.entries(cases(SLOTS, few, even))) {
      it(
        id,
        () => {
          // host: CPU drivers produce the inputs; each step's inputs are "sent" packed
          const host = k.make();
          const hostRng = new Rng(77);
          const hist = new ViewHistory<unknown>(28);
          const drivers = SLOTS.map(
            (slot) => new CpuDriver<unknown>(slot, 'normal', hostRng.fork(`cpu:${slot}`), k.policy),
          );
          const frames: PackedInput[][] = [];
          const hashes: number[] = [];
          for (let t = 0; t < 60 * 90 && !k.done(host); t++) {
            hist.push(structuredClone(host));
            drivers.forEach((d) => d.step(hist));
            frames.push(drivers.map((d) => packInput(d.out)));
            k.step(
              host,
              drivers.map((d) => d.out),
              hostRng,
              1 / 60,
            );
            hashes.push(stateHash(host, hostRng.getState()));
          }
          // follower: same start, only the received inputs
          const guest = wire(k.make());
          const guestRng = new Rng(77);
          const inputs = SLOTS.map(() => unpackInput([0, 0, 0]));
          wire(frames).forEach((f, t) => {
            f.forEach((v, i) => unpackInput(v, inputs[i]));
            k.step(guest, inputs, guestRng, 1 / 60);
            if (t % 60 === 59) expect(stateHash(guest, guestRng.getState())).toBe(hashes[t]);
          });
          expect(stateHash(guest, guestRng.getState())).toBe(hashes[hashes.length - 1]);
          expect(k.done(guest)).toBe(k.done(host));
        },
        60000,
      );
    }
  });
}

describe('resync', () => {
  it('overwrite makes a drifted state equal to the host one, keeping identities and local events', () => {
    const host = createTileDrop([0, 1, 2, 3]);
    const guest = createTileDrop([0, 1, 2, 3]);
    const rng = new Rng(3);
    const none = [0, 1, 2, 3].map(() => unpackInput([0, 0, 0]));
    const push = [0, 1, 2, 3].map(() => unpackInput([1, 0.5, 0]));
    for (let t = 0; t < 120; t++) stepTileDrop(host, push, rng, 1 / 60);
    for (let t = 0; t < 120; t++) stepTileDrop(guest, none, new Rng(9), 1 / 60);
    const bodies = guest.bodies;
    guest.events.length = 0;
    expect(stateHash(guest, { s: 1 })).not.toBe(stateHash(host, { s: 1 }));
    overwrite(guest, wire(host));
    expect(stateHash(guest, { s: 1 })).toBe(stateHash(host, { s: 1 }));
    expect(guest.bodies).toBe(bodies);
    expect(guest.events).toEqual([]);
  });
});
