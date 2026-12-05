import * as THREE from 'three';
import { cosmetic } from '../core/rng';

export type CameraMode = 'follow' | 'map' | 'cutscene';

/** Board camera (TDD §12.3): follow with damping, free map, scripted cutscenes, additive shake. */
export class BoardCamera {
  readonly camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.5, 400);
  readonly focus = new THREE.Vector3();
  private target = new THREE.Vector3();
  mode: CameraMode = 'follow';
  pitch = THREE.MathUtils.degToRad(50);
  distance = 22;
  private mapDistance = 40;
  private shakeAmp = 0;
  shakeEnabled = true;
  private cut: { pos: THREE.CatmullRomCurve3; look: THREE.CatmullRomCurve3; t: number; dur: number; resolve: () => void } | null = null;
  private tmp = new THREE.Vector3();
  private lookAt = new THREE.Vector3();

  constructor(private bounds: { min: number[]; max: number[] }) {}

  setTarget(p: THREE.Vector3, snap = false): void {
    this.target.copy(p);
    this.clamp(this.target);
    if (snap) this.focus.copy(this.target);
  }

  private clamp(v: THREE.Vector3) {
    v.x = THREE.MathUtils.clamp(v.x, this.bounds.min[0]!, this.bounds.max[0]!);
    v.z = THREE.MathUtils.clamp(v.z, this.bounds.min[2]!, this.bounds.max[2]!);
  }

  enterMap(): void {
    this.mode = 'map';
    this.mapDistance = 40;
  }

  exitMap(): void {
    this.mode = 'follow';
  }

  /** Map mode: pan with move vector (screen up = −Z), zoom in/out. */
  pan(mx: number, my: number, zoom: number, dt: number): void {
    const speed = 18 + this.mapDistance * 0.4;
    this.target.x += mx * speed * dt;
    this.target.z -= my * speed * dt;
    this.clamp(this.target);
    this.mapDistance = THREE.MathUtils.clamp(this.mapDistance + zoom * 30 * dt, 22, 60);
  }

  shake(amount = 0.5): void {
    if (this.shakeEnabled) this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  /** Scripted camera move along position + look-at curves. */
  cutscene(pos: THREE.Vector3[], look: THREE.Vector3[], duration: number): Promise<void> {
    this.cut?.resolve();
    return new Promise((resolve) => {
      this.cut = {
        pos: new THREE.CatmullRomCurve3(pos),
        look: new THREE.CatmullRomCurve3(look),
        t: 0,
        dur: duration,
        resolve,
      };
      this.mode = 'cutscene';
    });
  }

  skipCutscene(): void {
    if (this.cut) this.cut.t = this.cut.dur;
  }

  /** Offset of the camera from its focus for a given distance. */
  offset(dist: number, out = this.tmp): THREE.Vector3 {
    return out.set(0, Math.sin(this.pitch) * dist, Math.cos(this.pitch) * dist);
  }

  update(dt: number): void {
    if (this.mode === 'cutscene' && this.cut) {
      const c = this.cut;
      c.t = Math.min(c.dur, c.t + dt);
      const k = c.t / c.dur;
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      c.pos.getPointAt(e, this.camera.position);
      c.look.getPointAt(e, this.lookAt);
      this.camera.lookAt(this.lookAt);
      this.focus.copy(this.lookAt);
      this.target.copy(this.lookAt);
      if (c.t >= c.dur) {
        this.cut = null;
        this.mode = 'follow';
        c.resolve();
      }
      return;
    }
    const lambda = this.mode === 'map' ? 8 : 4;
    const k = 1 - Math.exp(-lambda * dt);
    this.focus.lerp(this.target, k);
    const dist = this.mode === 'map' ? this.mapDistance : this.distance;
    this.camera.position.copy(this.focus).add(this.offset(dist));
    this.lookAt.copy(this.focus);
    if (this.shakeAmp > 0.001) {
      this.camera.position.x += (cosmetic.next() - 0.5) * this.shakeAmp;
      this.camera.position.y += (cosmetic.next() - 0.5) * this.shakeAmp;
      this.shakeAmp *= Math.exp(-8 * dt);
    }
    this.camera.lookAt(this.lookAt);
  }
}
