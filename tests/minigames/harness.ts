import { Rng } from '../../src/core/rng';
import { CpuDriver, ViewHistory } from '../../src/minigames/kit/CpuDriver';
import type { Difficulty } from '../../src/board/types';
import type { PlayerInput } from '../../src/core/input-types';

/** Run a pure minigame with CPU drivers until finished (or maxTicks). */
export function runCpus<S>(opts: {
  state: S;
  slots: number[];
  difficulty: Difficulty | Difficulty[];
  seed: number;
  step: (s: S, inputs: PlayerInput[], rng: Rng, dt: number) => void;
  policy: (s: S, slot: number, d: Difficulty, rng: Rng) => PlayerInput;
  finished: (s: S) => boolean;
  maxTicks?: number;
}): { state: S; ticks: number } {
  const rng = new Rng(opts.seed);
  const hist = new ViewHistory<S>(28);
  const drivers = opts.slots.map(
    (slot, i) =>
      new CpuDriver<S>(slot, Array.isArray(opts.difficulty) ? opts.difficulty[i]! : opts.difficulty, rng.fork(`cpu${slot}`), opts.policy),
  );
  let ticks = 0;
  const max = opts.maxTicks ?? 60 * 120;
  while (!opts.finished(opts.state) && ticks < max) {
    hist.push(structuredClone(opts.state));
    drivers.forEach((d) => d.step(hist));
    opts.step(opts.state, drivers.map((d) => d.out), rng, 1 / 60);
    ticks++;
  }
  return { state: opts.state, ticks };
}
