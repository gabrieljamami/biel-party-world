import * as THREE from 'three';
import { MANIFEST, type AssetId } from './manifest.gen';

/**
 * Pivot correction (TDD §9.4). Returns the local offset (already scaled) that makes the
 * model stand on the origin of its holder.
 */
export function pivotOffset(id: AssetId, scale: number, keepPivot = false, out = new THREE.Vector3()): THREE.Vector3 {
  const e = MANIFEST[id];
  const pivot: string = e.pivot;
  const min = e.bounds.min;
  const max = e.bounds.max;
  out.set(0, 0, 0);
  if (pivot.startsWith('tile-center')) return out;
  if (pivot.startsWith('above-origin')) out.y = -1 * scale;
  else if (pivot.startsWith('center') || pivot.startsWith('custom')) out.y = -min[1]! * scale;
  if (pivot.endsWith('offcenter') && !keepPivot) {
    out.x = (-(min[0]! + max[0]!) / 2) * scale;
    out.z = (-(min[2]! + max[2]!) / 2) * scale;
  }
  return out;
}

const _off = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();
const Y = new THREE.Vector3(0, 1, 0);

/** World matrix for a model root placed at `pos` with yaw `rotYDeg` (degrees) and `scale`. */
export function placementMatrix(
  id: AssetId,
  pos: readonly number[],
  rotYDeg: number,
  scale: number,
  keepPivot = false,
  out = new THREE.Matrix4(),
): THREE.Matrix4 {
  pivotOffset(id, scale, keepPivot, _off);
  _q.setFromAxisAngle(Y, THREE.MathUtils.degToRad(rotYDeg));
  _s.set(scale, scale, scale);
  _p.set(pos[0]!, pos[1]!, pos[2]!);
  out.compose(_p, _q, new THREE.Vector3(1, 1, 1));
  _m.compose(_off, new THREE.Quaternion(), _s);
  return out.multiply(_m);
}

/** Model height in world units at a given scale. */
export function modelHeight(id: AssetId, scale: number): number {
  const b = MANIFEST[id].bounds;
  return (b.max[1]! - b.min[1]!) * scale;
}
