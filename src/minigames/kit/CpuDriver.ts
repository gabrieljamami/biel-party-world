/**
 * CPU noise wrapper (TDD §16.2): the policy sees the logic state from `delay` ticks ago and,
 * with probability p per 12-tick window, its move is rotated ±60° and presses get ≤6 ticks of jitter.
 */
import { CPU_DRIVER } from '../../config/balance';
import type { Difficulty } from '../../board/types';
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Rng } from '../../core/rng';

/** Ring buffer of past logic snapshots shared by every driver of a minigame. */
export class ViewHistory<V> {
  private buf: V[] = [];
  constructor(private size = CPU_DRIVER.easy.delayTicks + 1) {}
  push(v: V): void {
    this.buf.push(v);
    if (this.buf.length > this.size) this.buf.shift();
  }
  /** snapshot from `delay` ticks ago (oldest available early on) */
  ago(delay: number): V | undefined {
    return this.buf[Math.max(0, this.buf.length - 1 - delay)];
  }
  clear(): void {
    this.buf.length = 0;
  }
}

type Btn = 'a' | 'b' | 'c';
const BTNS: readonly Btn[] = ['a', 'b', 'c'];

export class CpuDriver<V> {
  readonly out: PlayerInput = emptyInput();
  private tick = 0;
  private rot = 0;
  private jitter = 0;
  private pending: Record<Btn, number> = { a: 0, b: 0, c: 0 };
  private want: Record<Btn, boolean> = { a: false, b: false, c: false };
  private prev: Record<Btn, boolean> = { a: false, b: false, c: false };
  readonly delay: number;
  readonly noise: number;

  constructor(
    readonly slot: number,
    readonly difficulty: Difficulty,
    private rng: Rng,
    private policy: (view: V, slot: number, difficulty: Difficulty, rng: Rng) => PlayerInput,
  ) {
    const d = CPU_DRIVER[difficulty];
    this.delay = d.delayTicks;
    this.noise = d.noise;
  }

  /** Call once per fixed tick, before input sampling. */
  step(history: ViewHistory<V>): void {
    const view = history.ago(this.delay);
    if (this.tick % CPU_DRIVER.windowTicks === 0) {
      const noisy = this.rng.chance(this.noise);
      this.rot = noisy ? this.rng.range(-Math.PI / 3, Math.PI / 3) : 0;
      this.jitter = noisy ? this.rng.int(0, 6) : 0;
    }
    this.tick++;
    const want = view === undefined ? emptyInput() : this.policy(view, this.slot, this.difficulty, this.rng);
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    this.out.move.x = want.move.x * c - want.move.y * s;
    this.out.move.y = want.move.x * s + want.move.y * c;
    // presses: rising edge of intent, optionally delayed by jitter ticks
    for (const k of BTNS) {
      const w = want[k] ?? { down: false, pressed: false };
      const on = w.down || w.pressed;
      if (on && !this.want[k]) this.pending[k] = this.jitter + 1;
      this.want[k] = on;
      let down = this.out[k].down;
      if (this.pending[k] > 0) {
        if (this.pending[k] === 1) down = true;
        this.pending[k]--;
      } else if (!on) down = false;
      // a tap (pressed without down) releases on the next tick
      if (down && !on && this.prev[k]) down = false;
      this.out[k].pressed = down && !this.prev[k];
      this.out[k].released = !down && this.prev[k];
      this.out[k].down = down;
      this.prev[k] = down;
    }
  }
}
