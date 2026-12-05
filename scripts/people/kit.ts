/**
 * People kit: builds a playable character from the bunny (Character.gltf) by editing its meshes and
 * adding new parts, keeping the skeleton and every clip. Used by scripts/build-assets.ts.
 *
 * All coordinates are the bunny's bind-pose model space: +Y up, faces +Z, the character's left is +X,
 * feet at y≈0, head joint at y≈1.67, top of the hood at y≈2.95 (the model is shown at scale 0.42).
 */
import { Document, NodeIO, type Material, type Node, type Primitive, type Accessor } from '@gltf-transform/core';
import * as THREE from 'three';

export interface PersonRecipe {
  /** Asset id (manifest key) and output file name, e.g. 'Biel'. */
  id: string;
  build(k: PersonKit): void;
}

export interface Tri {
  a: THREE.Vector3;
  b: THREE.Vector3;
  c: THREE.Vector3;
  centroid: THREE.Vector3;
  normal: THREE.Vector3;
}

/** A material name, or null to delete the triangle, or undefined to leave it where it is. */
export type Classify = (t: Tri) => string | null | undefined;

export interface SurfaceHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);

export class PersonKit {
  readonly doc: Document;
  private buffer;

  constructor(doc: Document) {
    this.doc = doc;
    this.buffer = doc.getRoot().listBuffers()[0]!;
  }

  static async fromBunny(io: NodeIO, gltfPath: string): Promise<PersonKit> {
    return new PersonKit(await io.read(gltfPath));
  }

  /** Mesh node by name: 'Arms' | 'Body' | 'Ears' | 'Head'. */
  meshNode(name: string): Node {
    const n = this.doc
      .getRoot()
      .listNodes()
      .find((x) => x.getName() === name && x.getMesh());
    if (!n) throw new Error(`no mesh node ${name}`);
    return n;
  }

  private skin() {
    return this.doc.getRoot().listSkins()[0]!;
  }

  jointIndex(name: string): number {
    const i = this.skin()
      .listJoints()
      .findIndex((j) => j.getName() === name);
    if (i < 0) throw new Error(`no joint ${name}`);
    return i;
  }

  removeMesh(name: string): void {
    const n = this.meshNode(name);
    n.getMesh()!.dispose();
    n.dispose();
  }

  /** Get a material by name, creating it (or recolouring it) when a colour is given. */
  material(name: string, hex?: string): Material {
    let m = this.doc
      .getRoot()
      .listMaterials()
      .find((x) => x.getName() === name);
    if (!m) {
      if (!hex) throw new Error(`no material ${name}`);
      m = this.doc.createMaterial(name).setMetallicFactor(0).setRoughnessFactor(0.5);
    }
    if (hex) {
      const c = new THREE.Color(hex); // linear working space
      m.setBaseColorFactor([c.r, c.g, c.b, 1]);
    }
    return m;
  }

  private prims(node: string, mat: string): Primitive[] {
    return this.meshNode(node)
      .getMesh()!
      .listPrimitives()
      .filter((p) => p.getMaterial()?.getName() === mat);
  }

  private tris(p: Primitive): { idx: number[]; tri: Tri }[] {
    const pos = p.getAttribute('POSITION')!;
    const ind = p.getIndices()!.getArray()!;
    const out: { idx: number[]; tri: Tri }[] = [];
    for (let i = 0; i < ind.length; i += 3) {
      const idx = [ind[i]!, ind[i + 1]!, ind[i + 2]!];
      const [a, b, c] = idx.map((k) => v3(pos.getElement(k, [])));
      const centroid = a!.clone().add(b!).add(c!).divideScalar(3);
      const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
      out.push({ idx, tri: { a: a!, b: b!, c: c!, centroid, normal } });
    }
    return out;
  }

  private indexAccessor(list: number[]): Accessor {
    return this.doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(list)).setBuffer(this.buffer);
  }

  /** Move triangles of node/material to other materials (sharing the vertex data), or delete them. */
  split(node: string, mat: string, classify: Classify): void {
    for (const p of this.prims(node, mat)) {
      const groups = new Map<string | null, number[]>();
      for (const { idx, tri } of this.tris(p)) {
        const r = classify(tri);
        const key = r === undefined ? mat : r;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(...idx);
      }
      const mesh = this.meshNode(node).getMesh()!;
      for (const [key, list] of groups) {
        if (key === null || key === mat) continue;
        const np = this.doc.createPrimitive().setMaterial(this.material(key)).setIndices(this.indexAccessor(list));
        for (const s of p.listSemantics()) np.setAttribute(s, p.getAttribute(s));
        mesh.addPrimitive(np);
      }
      const keep = groups.get(mat) ?? [];
      if (keep.length) p.setIndices(this.indexAccessor(keep));
      else p.dispose();
    }
  }

  /** Move vertices of node/material in place. */
  deform(node: string, mat: string, fn: (p: THREE.Vector3) => void): void {
    for (const p of this.prims(node, mat)) {
      const pos = p.getAttribute('POSITION')!;
      for (let i = 0; i < pos.getCount(); i++) {
        const v = v3(pos.getElement(i, []));
        fn(v);
        pos.setElement(i, [v.x, v.y, v.z]);
      }
    }
  }

  /**
   * Copy the selected triangles of node/material into a new skinned primitive (keeping their
   * joints and weights) and move each copied vertex with `fn(position, normal)`. Normals are averaged
   * over shared positions, so the shell does not tear at hard edges. Good for hair grown from the skull.
   */
  shell(node: string, mat: string, select: (t: Tri) => boolean, newMat: string, fn: (p: THREE.Vector3, n: THREE.Vector3) => void): void {
    const key = (v: THREE.Vector3) => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
    const P: number[] = [];
    const J: number[] = [];
    const W: number[] = [];
    const normals = new Map<string, THREE.Vector3>();
    for (const p of this.prims(node, mat)) {
      const jt = p.getAttribute('JOINTS_0')!;
      const wt = p.getAttribute('WEIGHTS_0')!;
      for (const { idx, tri } of this.tris(p)) {
        if (!select(tri)) continue;
        const area = new THREE.Triangle(tri.a, tri.b, tri.c).getArea();
        [tri.a, tri.b, tri.c].forEach((v, i) => {
          P.push(v.x, v.y, v.z);
          J.push(...jt.getElement(idx[i]!, []));
          W.push(...wt.getElement(idx[i]!, []));
          const k = key(v);
          normals.set(k, (normals.get(k) ?? new THREE.Vector3()).addScaledVector(tri.normal, area));
        });
      }
    }
    const v = new THREE.Vector3();
    for (let i = 0; i < P.length; i += 3) {
      v.set(P[i]!, P[i + 1]!, P[i + 2]!);
      const n = normals.get(key(v))!.clone().normalize();
      fn(v, n);
      P[i] = v.x;
      P[i + 1] = v.y;
      P[i + 2] = v.z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    smoothNormals(g, 50);
    this.addSkinned(node, g, newMat, new Uint8Array(J), new Float32Array(W));
  }

  /** Ray-cast down −Z onto node/material: the frontmost surface point at (x, y). */
  surface(node: string, mat: string): (x: number, y: number) => SurfaceHit | null {
    const tris = this.prims(node, mat).flatMap((p) => this.tris(p).map((t) => t.tri));
    const ray = new THREE.Ray();
    const hit = new THREE.Vector3();
    return (x, y) => {
      ray.set(new THREE.Vector3(x, y, 10), new THREE.Vector3(0, 0, -1));
      let best: SurfaceHit | null = null;
      for (const t of tris) {
        if (!ray.intersectTriangle(t.a, t.b, t.c, false, hit)) continue;
        if (!best || hit.z > best.point.z) {
          const n = t.normal.clone();
          if (n.z < 0) n.negate();
          best = { point: hit.clone(), normal: n };
        }
      }
      return best;
    };
  }

  /**
   * Add three.js geometry (model space) to a mesh node, skinned 100% to one joint.
   * Front faces must wind counter-clockwise (three's built-in geometries do).
   */
  add(node: string, geo: THREE.BufferGeometry, mat: string, joint: string): void {
    const n = geo.getAttribute('position').count;
    const J = new Uint8Array(n * 4);
    const W = new Float32Array(n * 4);
    const j = this.jointIndex(joint);
    for (let i = 0; i < n; i++) {
      J[i * 4] = j;
      W[i * 4] = 1;
    }
    this.addSkinned(node, geo, mat, J, W);
  }

  private addSkinned(node: string, g: THREE.BufferGeometry, mat: string, J: Uint8Array<ArrayBuffer>, W: Float32Array<ArrayBuffer>): void {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    const n = pos.count;
    const P = new Float32Array(n * 3);
    const N = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      P.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
      const nv = new THREE.Vector3(nrm.getX(i), nrm.getY(i), nrm.getZ(i)).normalize();
      N.set([nv.x, nv.y, nv.z], i * 3);
    }
    const index = g.index ? Array.from(g.index.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i);
    const acc = (type: 'VEC3' | 'VEC4', arr: Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>) => this.doc.createAccessor().setType(type).setArray(arr).setBuffer(this.buffer);
    const prim = this.doc
      .createPrimitive()
      .setMaterial(this.material(mat))
      .setIndices(this.indexAccessor(index))
      .setAttribute('POSITION', acc('VEC3', P))
      .setAttribute('NORMAL', acc('VEC3', N))
      .setAttribute('JOINTS_0', acc('VEC4', J))
      .setAttribute('WEIGHTS_0', acc('VEC4', W));
    this.meshNode(node).getMesh()!.addPrimitive(prim);
  }
}

// ------------------------------------------------------------------ geometry helpers

/** Split every triangle into 4, `times` times (non-indexed output). */
export function tessellate(geo: THREE.BufferGeometry, times = 1): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (let t = 0; t < times; t++) {
    const p = g.getAttribute('position');
    const out: number[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      const ab = a.clone().lerp(b, 0.5);
      const bc = b.clone().lerp(c, 0.5);
      const ca = c.clone().lerp(a, 0.5);
      for (const [x, y, z] of [
        [a, ab, ca],
        [ab, b, bc],
        [ca, bc, c],
        [ab, bc, ca],
      ] as const)
        out.push(x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z);
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  }
  return g;
}

/**
 * Wrap flat geometry built in the XY plane onto a surface: each vertex moves to the surface point
 * at its (x, y), pushed out along the surface normal by `offset + z` (z = the vertex's own depth).
 */
export function conform(geo: THREE.BufferGeometry, surf: (x: number, y: number) => SurfaceHit | null, offset: number): THREE.BufferGeometry {
  const g = geo.clone();
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const hit = surf(p.getX(i), p.getY(i));
    if (!hit) throw new Error(`conform: no surface at ${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)}`);
    const q = hit.point.clone().addScaledVector(hit.normal, offset + p.getZ(i));
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}

/** A flat polygon (XY, CCW points) with some thickness in +Z, ready for conform(). */
export function patch(points: [number, number][], thickness = 0, subdiv = 2): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  if (thickness <= 0) return tessellate(new THREE.ShapeGeometry(shape), subdiv);
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, steps: 1 });
  return tessellate(g, subdiv);
}

/** Mirror a geometry across X (character's left ↔ right), fixing the winding. */
export function mirrorX(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i += 3) {
    const x = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)] as const;
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    p.setXYZ(i + 2, ...x);
  }
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}

/** Non-indexed geometry: per-vertex normals averaged over faces at the same position within `maxAngle` degrees. */
export function smoothNormals(g: THREE.BufferGeometry, maxAngle: number): void {
  const pos = g.getAttribute('position');
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const faceN: THREE.Vector3[] = [];
  const at = new Map<string, number[]>();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    const t = new THREE.Triangle(a, b, c);
    const f = faceN.length;
    faceN.push(t.getNormal(new THREE.Vector3()).multiplyScalar(Math.max(t.getArea(), 1e-6)));
    for (let k = 0; k < 3; k++) {
      const key3 = key(i + k);
      if (!at.has(key3)) at.set(key3, []);
      at.get(key3)!.push(f);
    }
  }
  const cos = Math.cos((maxAngle * Math.PI) / 180);
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const own = faceN[Math.floor(i / 3)]!.clone().normalize();
    const sum = new THREE.Vector3();
    for (const f of at.get(key(i))!) if (faceN[f]!.clone().normalize().dot(own) >= cos) sum.add(faceN[f]!);
    sum.normalize();
    out.set([sum.x, sum.y, sum.z], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}
