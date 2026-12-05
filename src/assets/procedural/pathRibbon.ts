import * as THREE from 'three';
import type { BoardDef } from '../../board/types';
import type { SpaceLookup } from '../../board-view/coords';

const WIDTH = 0.34;
const LIFT = 0.02;

/** One merged ribbon mesh along every graph edge, with arrowheads (TDD §10.4). Geometry is owned by the caller. */
export function buildPathRibbon(def: BoardDef, look: SpaceLookup): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z, a.x, a.y, a.z, d.x, d.y, d.z, c.x, c.y, c.z);
  };
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let edgeIndex = 0;
  for (const s of def.spaces) {
    const junction = s.next.length > 1;
    for (const n of s.next) {
      const a = look.get(s.id).clone();
      const b = look.get(n).clone();
      a.y -= 0.07 - LIFT;
      b.y -= 0.07 - LIFT;
      dir.subVectors(b, a);
      const len = dir.length();
      dir.normalize();
      side.crossVectors(dir, up).normalize().multiplyScalar(WIDTH / 2);
      // start/end at disc rims
      const rimA = s.type.startsWith('passing') ? 0.5 : 0.75;
      const rimB = look.space(n).type.startsWith('passing') ? 0.5 : 0.75;
      if (len <= rimA + rimB + 0.05) continue;
      const p0 = a.clone().addScaledVector(dir, rimA);
      const p1 = b.clone().addScaledVector(dir, -rimB);
      const arrow = junction || !!s.edgeFlags || edgeIndex % 3 === 0;
      const headLen = arrow ? 0.45 : 0;
      const bodyEnd = p1.clone().addScaledVector(dir, -headLen);
      quad(
        p0.clone().sub(side),
        bodyEnd.clone().sub(side),
        bodyEnd.clone().add(side),
        p0.clone().add(side),
      );
      if (arrow) {
        const w = side.clone().multiplyScalar(2.3);
        tri(bodyEnd.clone().sub(w), p1, bodyEnd.clone().add(w));
      }
      edgeIndex++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // force normals up so double-sided winding doesn't matter
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  return g;
}
