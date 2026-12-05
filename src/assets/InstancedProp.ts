import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetRegistry } from './AssetRegistry';
import type { AssetId } from './manifest.gen';
import { pivotOffset } from './placement';
import { scaleOf } from '../config/scales';

/**
 * An asset rendered as InstancedMesh(es), one per material (coins, clouds, minigame props).
 * Matrices passed to setMatrixAt place the model's ground point (pivot-corrected, scaled).
 */
export class InstancedProp {
  readonly group = new THREE.Group();
  readonly meshes: THREE.InstancedMesh[] = [];
  private local = new THREE.Matrix4();
  private owned: THREE.BufferGeometry[] = [];
  private tmp = new THREE.Matrix4();
  count = 0;

  constructor(
    reg: AssetRegistry,
    readonly id: AssetId,
    readonly capacity: number,
    opts: { scale?: number; castShadow?: boolean; receiveShadow?: boolean; pivot?: 'ground' | 'center' } = {},
  ) {
    const scale = opts.scale ?? scaleOf(id);
    const off = opts.pivot === 'center' ? new THREE.Vector3() : pivotOffset(id, scale);
    this.local.compose(off, new THREE.Quaternion(), new THREE.Vector3(scale, scale, scale));
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const part of reg.geometryParts(id)) {
      const g = part.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(this.local, part.matrix));
      const list = byMat.get(part.material) ?? [];
      list.push(g);
      byMat.set(part.material, list);
    }
    for (const [mat, geos] of byMat) {
      const merged = geos.length > 1 ? mergeGeometries(geos, false)! : geos[0]!;
      if (geos.length > 1) geos.forEach((g) => g.dispose());
      this.owned.push(merged);
      const mesh = new THREE.InstancedMesh(merged, mat, capacity);
      mesh.castShadow = opts.castShadow ?? true;
      mesh.receiveShadow = opts.receiveShadow ?? true;
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  setMatrixAt(i: number, m: THREE.Matrix4): void {
    for (const mesh of this.meshes) mesh.setMatrixAt(i, m);
  }

  /** Per-instance tint (multiplies the material colours). Call commitColors() after a batch. */
  setColorAt(i: number, c: THREE.Color): void {
    for (const mesh of this.meshes) mesh.setColorAt(i, c);
  }

  commitColors(): void {
    for (const mesh of this.meshes) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  setCount(n: number): void {
    this.count = Math.min(n, this.capacity);
    for (const mesh of this.meshes) mesh.count = this.count;
  }

  commit(): void {
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  /** compose helper */
  static compose(out: THREE.Matrix4, x: number, y: number, z: number, rotY = 0, scale = 1, rotX = 0): THREE.Matrix4 {
    const q = _q.setFromEuler(_e.set(rotX, rotY, 0));
    return out.compose(_v.set(x, y, z), q, _s.set(scale, scale, scale));
  }

  dispose(): void {
    this.owned.forEach((g) => g.dispose());
    this.meshes.forEach((m) => m.dispose());
    this.group.removeFromParent();
    void this.tmp;
  }
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
