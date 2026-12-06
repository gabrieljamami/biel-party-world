/**
 * Procedural fruit models for Fruit Match, one merged geometry per colour per kind (cheap to clone).
 * Each sits on y = 0, about 1.4 units across, readable from the top-down minigame camera.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FRUITS } from './logic';

type Part = [color: string, geo: THREE.BufferGeometry];

const sphere = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  new THREE.SphereGeometry(r, 20, 14).scale(sx, sy, sz).translate(x, y, z);
const stem = (x: number, y: number, z: number, len = 0.32, tilt = 0.25) =>
  new THREE.CylinderGeometry(0.045, 0.06, len, 6).rotateZ(tilt).translate(x, y + len / 2, z);
const leaf = (x: number, y: number, z: number, rot = 0.6, size = 0.26) =>
  new THREE.SphereGeometry(size, 10, 6).scale(1, 0.25, 0.5).rotateZ(rot).translate(x, y, z);

function parts(kind: number): Part[] {
  switch (FRUITS[kind]) {
    case 'maçã':
      return [
        ['#e8322b', sphere(0.6, 0, 0.56, 0, 1, 0.92, 1)],
        ['#6b3f1d', stem(0, 1.0, 0)],
        ['#3fae3a', leaf(0.22, 1.2, 0)],
      ];
    case 'banana': {
      // two curved fingers lying on the tile
      const finger = (dz: number, ry: number) =>
        new THREE.TorusGeometry(0.62, 0.17, 10, 20, Math.PI * 0.75)
          .scale(1, 1, 0.8)
          .rotateX(Math.PI / 2)
          .rotateY(Math.PI * 0.125 + ry)
          .translate(0, 0.2, dz - 0.35);
      const body = mergeGeometries([finger(0, 0), finger(0.22, 0.12)])!;
      // brown tips at the stalk end of each finger (arc start: (0.62, 0, 0) rotated by π/8 about Y)
      const tip = (dz: number, ry: number) => sphere(0.1, 0.62 * Math.cos(Math.PI * 0.125 + ry), 0.2, -0.62 * Math.sin(Math.PI * 0.125 + ry) + dz - 0.35);
      const tips = mergeGeometries([tip(0, 0), tip(0.22, 0.12)])!;
      // centre the bunch on the tile
      body.computeBoundingBox();
      const c = body.boundingBox!.getCenter(new THREE.Vector3());
      body.translate(-c.x, 0, -c.z);
      tips.translate(-c.x, 0, -c.z);
      return [
        ['#ffd83a', body],
        ['#6b4a1d', tips],
      ];
    }
    case 'uva': {
      const balls: THREE.BufferGeometry[] = [];
      const rows = [
        [0, 1.05, [-0.36, 0, 0.36]],
        [0.2, 0.78, [-0.18, 0.18]],
        [0.38, 0.5, [0]],
      ] as const;
      for (const [, y, xs] of rows) for (const x of xs) for (const z of [-0.17, 0.17]) balls.push(sphere(0.2, x, y, z));
      balls.push(sphere(0.2, 0, 0.3, 0));
      return [
        ['#8a3fd1', mergeGeometries(balls)!],
        ['#4d8f2c', stem(0, 1.2, 0, 0.3, 0)],
        ['#3fae3a', leaf(0.25, 1.32, 0, 0.3, 0.3)],
      ];
    }
    case 'laranja':
      return [
        ['#ff8a1c', sphere(0.6, 0, 0.6, 0)],
        ['#3fae3a', leaf(0.12, 1.2, 0, 0.3, 0.24)],
        ['#5a7a20', sphere(0.07, 0, 1.19, 0)],
      ];
    case 'morango': {
      const body = new THREE.SphereGeometry(0.55, 20, 14);
      // taper the bottom into a point: a strawberry shape, tip down
      const p = body.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k);
        const t = y < 0 ? 1 + (y / 0.55) * 0.65 : 1;
        p.setX(k, p.getX(k) * t);
        p.setZ(k, p.getZ(k) * t);
        p.setY(k, y * (y < 0 ? 1.25 : 0.8));
      }
      body.computeVertexNormals();
      body.translate(0, 0.72, 0);
      const seeds: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 10; k++) {
        const a = k * 2.4;
        const y = 0.45 + (k % 3) * 0.2;
        const r = 0.52 - (0.9 - y) * 0.45;
        seeds.push(sphere(0.045, Math.cos(a) * r, y, Math.sin(a) * r));
      }
      const crown: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 5; k++) crown.push(leaf(0, 0, 0, 0.15, 0.24).translate(0.2, 0, 0).rotateY((k / 5) * Math.PI * 2).translate(0, 1.15, 0));
      const list: Part[] = [
        ['#f02a3c', body],
        ['#ffe27a', mergeGeometries(seeds)!],
        ['#3fae3a', mergeGeometries([...crown, stem(0, 1.15, 0, 0.18, 0)])!],
      ];
      // lying on its side, so from above it reads as a cone (not a round apple)
      let minY = Infinity;
      for (const [, g] of list) {
        g.translate(0, -0.72, 0).rotateX(Math.PI / 2 - 0.25);
        g.computeBoundingBox();
        minY = Math.min(minY, g.boundingBox!.min.y);
      }
      for (const [, g] of list) g.translate(0, -minY, -0.1);
      return list;
    }
    case 'melancia': {
      // a slice lying flat: green rind, white band, red flesh, black seeds
      const slice = (r: number, h: number, y: number) => new THREE.CylinderGeometry(r, r, h, 24, 1, false, 0, Math.PI).translate(0, y, 0.28);
      const seeds: THREE.BufferGeometry[] = [];
      for (const [x, z] of [
        [-0.3, -0.1],
        [0, -0.25],
        [0.3, -0.1],
        [-0.15, 0.1],
        [0.15, 0.1],
      ])
        seeds.push(sphere(0.06, x!, 0.36, z! + 0.0, 1, 0.5, 1.5));
      return [
        ['#2f9a3a', slice(0.82, 0.3, 0.15)],
        ['#f4f1d0', slice(0.74, 0.32, 0.17)],
        ['#ff4a5a', slice(0.66, 0.36, 0.18)],
        ['#1d1d1d', mergeGeometries(seeds)!],
      ];
    }
    case 'pera':
      return [
        ['#b6d43a', mergeGeometries([sphere(0.52, 0, 0.5, 0), sphere(0.34, 0, 1.0, 0)])!],
        ['#6b3f1d', stem(0, 1.28, 0, 0.26, 0.2)],
        ['#3fae3a', leaf(0.2, 1.45, 0, 0.5, 0.22)],
      ];
    case 'cereja': {
      const s1 = new THREE.CylinderGeometry(0.035, 0.035, 0.85, 6).rotateZ(-0.45).translate(-0.12, 0.72, 0);
      const s2 = new THREE.CylinderGeometry(0.035, 0.035, 0.85, 6).rotateZ(0.45).translate(0.12, 0.72, 0);
      return [
        ['#c4122b', mergeGeometries([sphere(0.34, -0.32, 0.34, 0), sphere(0.34, 0.32, 0.34, 0.05)])!],
        ['#4d8f2c', mergeGeometries([s1, s2])!],
        ['#3fae3a', leaf(0.2, 1.12, 0, 0.4, 0.24)],
      ];
    }
  }
  return [['#ffffff', sphere(0.5, 0, 0.5, 0)]];
}

/** Builds and caches every kind's merged parts; `make(kind)` returns a new Group sharing them. */
export class FruitKit {
  private cache = new Map<number, { geo: THREE.BufferGeometry; mat: THREE.Material }[]>();
  private mats = new Map<string, THREE.MeshStandardMaterial>();

  private mat(color: string): THREE.MeshStandardMaterial {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
      this.mats.set(color, m);
    }
    return m;
  }

  private kind(kind: number) {
    let list = this.cache.get(kind);
    if (!list) {
      list = parts(kind).map(([color, geo]) => ({ geo, mat: this.mat(color) }));
      this.cache.set(kind, list);
    }
    return list;
  }

  make(kind: number, shadows = true): THREE.Group {
    const g = new THREE.Group();
    for (const p of this.kind(kind)) {
      const mesh = new THREE.Mesh(p.geo, p.mat);
      mesh.castShadow = shadows;
      g.add(mesh);
    }
    return g;
  }

  dispose(): void {
    this.cache.forEach((list) => list.forEach((p) => p.geo.dispose()));
    this.mats.forEach((m) => m.dispose());
    this.cache.clear();
    this.mats.clear();
  }
}
