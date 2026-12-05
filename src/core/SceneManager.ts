import * as THREE from 'three';

/** What gets rendered this frame (TDD §5.1). Board scene stays alive but unrendered during minigames. */
export class SceneManager {
  scene: THREE.Scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera = new THREE.PerspectiveCamera(35, 16 / 9, 0.5, 400);
  private w = 16;
  private h = 9;

  set(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.scene = scene;
    this.camera = camera;
    this.fit();
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.fit();
  }

  fit(): void {
    this.camera.aspect = this.w / Math.max(1, this.h);
    this.camera.updateProjectionMatrix();
  }
}
