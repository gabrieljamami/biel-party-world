import * as THREE from 'three';

export const STEP = 1 / 60;

export interface LoopHooks {
  fixedUpdate(step: number, tick: number): void;
  frameUpdate(dt: number, alpha: number): void;
  render(): void;
}

/** Fixed 60 Hz logic + display-rate rendering with interpolation (TDD §5.3, D4). */
export class Loop {
  private timer = new THREE.Timer();
  private acc = 0;
  tick = 0;
  paused = false;
  /** Fixed-step multiplier (debug fast mode). Logic stays deterministic: just more steps per frame. */
  speed = 1;
  frameMs = 0;
  fps = 60;
  private fpsAcc = 0;
  private fpsFrames = 0;
  /**
   * Online play: keep the logic running while the tab is hidden (the host minimised, a guest
   * switched tabs). Browsers stop requestAnimationFrame for hidden tabs but not a worker's timer.
   */
  keepAlive = false;
  private ticker: Worker | null = null;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private hooks: LoopHooks,
  ) {
    this.timer.connect(document);
  }

  start(): void {
    this.renderer.setAnimationLoop(() => {
      if (!this.ticker) this.frame();
    });
    document.addEventListener('visibilitychange', () => this.syncTicker());
  }

  stop(): void {
    this.renderer.setAnimationLoop(null);
    this.stopTicker();
  }

  setKeepAlive(on: boolean): void {
    this.keepAlive = on;
    this.syncTicker();
  }

  private syncTicker(): void {
    if (document.hidden && this.keepAlive) {
      if (this.ticker) return;
      const src = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 16);'], { type: 'text/javascript' }));
      this.ticker = new Worker(src);
      URL.revokeObjectURL(src);
      this.ticker.onmessage = () => {
        if (!document.hidden || !this.keepAlive) this.stopTicker();
        else this.frame(false);
      };
    } else this.stopTicker();
  }

  private stopTicker(): void {
    this.ticker?.terminate();
    this.ticker = null;
  }

  private frame(draw = true): void {
    const t0 = performance.now();
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.25);
    if (!this.paused) {
      this.acc += dt * this.speed;
      let steps = 0;
      while (this.acc >= STEP && steps < 240) {
        this.hooks.fixedUpdate(STEP, this.tick);
        this.tick++;
        this.acc -= STEP;
        steps++;
      }
      if (steps >= 240) this.acc = 0;
    }
    const alpha = this.acc / STEP;
    this.hooks.frameUpdate(this.paused ? 0 : dt, alpha);
    if (draw) this.hooks.render();
    this.frameMs = performance.now() - t0;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
  }
}
