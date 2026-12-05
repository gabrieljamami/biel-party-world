import * as THREE from 'three';
import type { AssetRegistry, AssetInstance } from '../assets/AssetRegistry';
import { AssetRegistry as Reg } from '../assets/AssetRegistry';
import type { AssetId } from '../assets/manifest.gen';
import type { InstanceOptions } from '../assets/AssetRegistry';

export interface PlayOpts {
  fade?: number;
  once?: boolean;
  timeScale?: number;
  /** For once-clips: keep the last frame instead of returning to the base clip. */
  hold?: boolean;
}

/** Any skinned/animated pack model with one mixer and crossfades (TDD §11.1, §11.5). */
export class AnimatedView {
  readonly root = new THREE.Group();
  readonly model: AssetInstance;
  readonly mixer: THREE.AnimationMixer;
  protected current: THREE.AnimationAction | null = null;
  protected base: string | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private waiters = new Map<THREE.AnimationAction, () => void>();
  yaw = 0;
  paused = false;

  constructor(
    protected reg: AssetRegistry,
    readonly assetId: AssetId,
    opts: InstanceOptions = {},
  ) {
    this.model = reg.instance(assetId, opts);
    this.root.add(this.model);
    this.root.name = `${assetId}-view`;
    this.mixer = new THREE.AnimationMixer(this.model);
    this.mixer.addEventListener('finished', (e) => {
      const a = (e as unknown as { action: THREE.AnimationAction }).action;
      const w = this.waiters.get(a);
      if (w) {
        this.waiters.delete(a);
        w();
      }
    });
  }

  protected action(name: string): THREE.AnimationAction {
    let a = this.actions.get(name);
    if (!a) {
      a = this.mixer.clipAction(this.reg.clip(this.assetId, name));
      this.actions.set(name, a);
    }
    return a;
  }

  hasClip(name: string): boolean {
    return this.reg.clips(this.assetId).some((c) => c.name === name);
  }

  /** Play a clip by name. Loops unless once. Resolves when a once-clip finishes. */
  playClip(name: string, opts: PlayOpts = {}): Promise<void> {
    const fade = opts.fade ?? 0.15;
    const next = this.action(name);
    next.timeScale = opts.timeScale ?? 1;
    if (opts.once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
      this.base = name;
    }
    if (this.current === next && !opts.once) return Promise.resolve();
    const prev = this.current;
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    if (prev && prev !== next && fade > 0) {
      next.crossFadeFrom(prev, fade, false);
    } else if (prev && prev !== next) {
      prev.stop();
    }
    next.play();
    this.current = next;
    if (!opts.once) return Promise.resolve();
    // a previous waiter on this action resolves immediately
    this.waiters.get(next)?.();
    return new Promise<void>((resolve) => {
      this.waiters.set(next, () => {
        resolve();
        if (!opts.hold && this.current === next && this.base) this.playClip(this.base, { fade });
      });
    });
  }

  update(dt: number): void {
    if (!this.paused) this.mixer.update(dt);
  }

  faceTowards(x: number, z: number, dt: number, lambda = 12): void {
    const dx = x - this.root.position.x;
    const dz = z - this.root.position.z;
    if (dx * dx + dz * dz < 1e-6) return;
    this.setYawTarget(Math.atan2(dx, dz), dt, lambda);
  }

  setYawTarget(target: number, dt: number, lambda = 12): void {
    let d = target - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * (1 - Math.exp(-lambda * dt));
    this.root.rotation.y = this.yaw;
  }

  setYaw(y: number): void {
    this.yaw = y;
    this.root.rotation.y = y;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    Reg.disposeInstance(this.model);
    this.root.removeFromParent();
  }
}
