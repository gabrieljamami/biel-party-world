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

  constructor(
    private renderer: THREE.WebGLRenderer,
    private hooks: LoopHooks,
  ) {
    this.timer.connect(document);
  }

  start(): void {
    this.renderer.setAnimationLoop(() => this.frame());
  }

  stop(): void {
    this.renderer.setAnimationLoop(null);
  }

  private frame(): void {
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
    this.hooks.render();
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
