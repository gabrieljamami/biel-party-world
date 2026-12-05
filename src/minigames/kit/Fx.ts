import * as THREE from 'three';
import { createBlobShadow } from '../../core/stage';

/** Pooled bursts (explosions, puffs) and instanced ground markers for minigame views. */
export class Bursts {
  private items: { mesh: THREE.Mesh; t: number; life: number; size: number }[] = [];
  private geo = new THREE.SphereGeometry(1, 16, 12);
  constructor(
    private parent: THREE.Object3D,
    private color = '#FFB347',
  ) {}
  spawn(x: number, y: number, z: number, size = 1.6, life = 0.45): void {
    let it = this.items.find((i) => i.t >= i.life);
    if (!it) {
      const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: this.color, transparent: true, depthWrite: false }));
      this.parent.add(mesh);
      it = { mesh, t: 0, life, size };
      this.items.push(it);
    }
    it.t = 0;
    it.life = life;
    it.size = size;
    it.mesh.position.set(x, y, z);
    it.mesh.visible = true;
  }
  update(dt: number): void {
    for (const it of this.items) {
      if (it.t >= it.life) {
        it.mesh.visible = false;
        continue;
      }
      it.t += dt;
      const k = Math.min(1, it.t / it.life);
      it.mesh.scale.setScalar(0.2 + k * it.size);
      (it.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    }
  }
  dispose(): void {
    this.items.forEach((i) => {
      (i.mesh.material as THREE.Material).dispose();
      i.mesh.removeFromParent();
    });
    this.geo.dispose();
  }
}

/** Instanced blob markers (landing shadows). */
export class Markers {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private n = 0;
  constructor(parent: THREE.Object3D, capacity: number) {
    const blob = createBlobShadow(1);
    this.mesh = new THREE.InstancedMesh(blob.geometry, blob.material as THREE.Material, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    parent.add(this.mesh);
  }
  begin(): void {
    this.n = 0;
  }
  add(x: number, y: number, z: number, size: number): void {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.m.makeScale(size, 1, size).setPosition(x, y + 0.03, z);
    this.mesh.setMatrixAt(this.n++, this.m);
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
  }
}
