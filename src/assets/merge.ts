import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetRegistry } from './AssetRegistry';
import type { AssetId } from './manifest.gen';
import { variant } from './materials';

export interface Placement {
  id: AssetId;
  matrix: THREE.Matrix4;
  alt?: boolean;
}

/** Merge static placements into one mesh per material (D8). Caller disposes via the returned fn. */
export function mergePlacements(
  reg: AssetRegistry,
  list: readonly Placement[],
  opts: { castShadow?: boolean; receiveShadow?: boolean } = {},
): { group: THREE.Group; dispose(): void } {
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const m = new THREE.Matrix4();
  for (const p of list) {
    for (const part of reg.geometryParts(p.id)) {
      const mat = p.alt && /^Green/.test(part.material.name) ? variant(part.material, 'alt') : part.material;
      const g = part.geometry.clone().applyMatrix4(m.multiplyMatrices(p.matrix, part.matrix));
      const arr = buckets.get(mat) ?? [];
      arr.push(g);
      buckets.set(mat, arr);
    }
  }
  const group = new THREE.Group();
  const owned: THREE.BufferGeometry[] = [];
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    owned.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = opts.castShadow ?? false;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    group.add(mesh);
  }
  return {
    group,
    dispose() {
      owned.forEach((g) => g.dispose());
      group.removeFromParent();
    },
  };
}
