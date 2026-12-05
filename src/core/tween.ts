/** In-house tween helper (PRD §10.1). Time is advanced explicitly, so pause/fast-forward apply. */
export type Ease = (t: number) => number;

export const Ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => t * (2 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t: number) =>
    t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1,
};

interface Active {
  t: number;
  duration: number;
  ease: Ease;
  update: (k: number) => void;
  resolve: () => void;
  cancelled: boolean;
}

export class Tweens {
  private list: Active[] = [];
  timeScale = 1;

  /** Calls update(k) with eased k in [0,1] over `duration` seconds. */
  run(duration: number, update: (k: number) => void, ease: Ease = Ease.inOutQuad): Promise<void> & { cancel(): void } {
    let entry!: Active;
    const p = new Promise<void>((resolve) => {
      entry = { t: 0, duration: Math.max(1e-4, duration), ease, update, resolve, cancelled: false };
    }) as Promise<void> & { cancel(): void };
    this.list.push(entry);
    update(ease(0));
    p.cancel = () => {
      entry.cancelled = true;
      entry.resolve();
    };
    return p;
  }

  wait(seconds: number): Promise<void> {
    return this.run(seconds, () => {}, Ease.linear);
  }

  update(dt: number): void {
    const d = dt * this.timeScale;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i]!;
      if (a.cancelled) {
        this.list.splice(i, 1);
        continue;
      }
      a.t += d;
      const k = Math.min(1, a.t / a.duration);
      a.update(a.ease(k));
      if (k >= 1) {
        this.list.splice(i, 1);
        a.resolve();
      }
    }
  }

  clear(): void {
    for (const a of this.list) a.resolve();
    this.list.length = 0;
  }

  /** Drop every tween WITHOUT resolving (abandons awaiting flows, e.g. quitting a match). */
  drop(): void {
    this.list.length = 0;
  }

  get count(): number {
    return this.list.length;
  }
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
