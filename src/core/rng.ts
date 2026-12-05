/**
 * Seeded RNG (TDD §6). mulberry32 streams derived from a match seed.
 * Pure: no DOM, no three.js. Safe for rules code.
 */

export interface RngState {
  s: number;
}

/** FNV-1a 32-bit string hash. */
export function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  static fromLabel(seed: number | string, label: string): Rng {
    return new Rng(hash32(`${seed}:${label}`));
  }

  /** Uniform float in [0, 1). */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [lo, hi] inclusive. */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  range(lo: number, hi: number): number {
    return lo + this.next() * (hi - lo);
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error('Rng.pick on empty array');
    return arr[Math.floor(this.next() * arr.length)]!;
  }

  weighted<T>(entries: readonly (readonly [T, number])[]): T {
    let total = 0;
    for (const [, w] of entries) total += w;
    let r = this.next() * total;
    for (const [v, w] of entries) {
      r -= w;
      if (r < 0) return v;
    }
    return entries[entries.length - 1]![0];
  }

  /** Fisher–Yates on a copy. */
  shuffle<T>(arr: readonly T[]): T[] {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = out[i]!;
      out[i] = out[j]!;
      out[j] = tmp;
    }
    return out;
  }

  /** Approximately normal (mean 0, sd 1) via sum of uniforms (deterministic, no trig). */
  normal(): number {
    let s = 0;
    for (let i = 0; i < 6; i++) s += this.next();
    return (s - 3) * Math.SQRT2;
  }

  fork(label: string): Rng {
    return new Rng(hash32(`${this.s}:${label}`));
  }

  getState(): RngState {
    return { s: this.s };
  }

  setState(st: RngState): void {
    this.s = st.s >>> 0;
  }
}

/** Named streams per concern (D12). */
export interface RngStreams {
  board: Rng;
  cosmetic: Rng;
  cpu(slot: number): Rng;
  minigame(round: number, gameId: string): Rng;
}

export function createStreams(seed: number): RngStreams {
  const cpu = new Map<number, Rng>();
  return {
    board: Rng.fromLabel(seed, 'board'),
    cosmetic: Rng.fromLabel(seed, 'cosmetic'),
    cpu(slot: number) {
      let r = cpu.get(slot);
      if (!r) {
        r = Rng.fromLabel(seed, `cpu:${slot}`);
        cpu.set(slot, r);
      }
      return r;
    },
    minigame(round: number, gameId: string) {
      return Rng.fromLabel(seed, `${round}:${gameId}`);
    },
  };
}

/** Non-logic cosmetic randomness for views (particles etc). */
export const cosmetic = new Rng(hash32('cosmetic-global'));
