import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { MANIFEST, type AssetId } from './manifest.gen';
import { canonical } from './materials';
import { applyRecolor, type Recolor } from './recolor';
import { pivotOffset } from './placement';
import { scaleOf, DOUBLE_SIDED_IDS } from '../config/scales';

export interface LoadedAsset {
  id: AssetId;
  gltf: GLTF;
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

export interface GeometryPart {
  geometry: THREE.BufferGeometry; // float32 POSITION + NORMAL, registry-owned
  material: THREE.MeshStandardMaterial;
  matrix: THREE.Matrix4; // relative to the model root
}

export interface InstanceOptions {
  scale?: number;
  recolor?: Recolor;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** 'ground': holder origin = point where the model stands (default). 'raw': no pivot correction. */
  pivot?: 'ground' | 'raw';
  keepPivot?: boolean;
}

/** Returned by instance(): a holder Group whose child is the cloned model. */
export interface AssetInstance extends THREE.Group {
  userData: { assetId: AssetId; model: THREE.Object3D; ownedMaterials: THREE.Material[] };
}

const NO_CAST = (id: AssetId) => {
  const c: string = MANIFEST[id].category;
  return c.startsWith('platforms') || id.startsWith('Cloud');
};

export class AssetRegistry {
  private loader: GLTFLoader;
  private cache = new Map<AssetId, Promise<LoadedAsset>>();
  private loaded = new Map<AssetId, LoadedAsset>();
  private parts = new Map<AssetId, GeometryPart[]>();

  constructor(manager?: THREE.LoadingManager) {
    this.loader = new GLTFLoader(manager);
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  isLoaded(id: AssetId): boolean {
    return this.loaded.has(id);
  }

  load(id: AssetId): Promise<LoadedAsset> {
    let p = this.cache.get(id);
    if (!p) {
      p = this.loader.loadAsync(MANIFEST[id].url).then((gltf) => {
        const asset = this.normalise(id, gltf);
        this.loaded.set(id, asset);
        return asset;
      });
      this.cache.set(id, p);
    }
    return p;
  }

  async preload(ids: readonly AssetId[], onProgress?: (p: number) => void): Promise<void> {
    const unique = [...new Set(ids)];
    let done = 0;
    onProgress?.(unique.length === 0 ? 1 : 0);
    await Promise.all(
      unique.map((id) =>
        this.load(id).then(() => {
          done++;
          onProgress?.(done / unique.length);
        }),
      ),
    );
  }

  get(id: AssetId): LoadedAsset {
    const a = this.loaded.get(id);
    if (!a) throw new Error(`Asset "${id}" was not preloaded`);
    return a;
  }

  clips(id: AssetId): THREE.AnimationClip[] {
    return this.get(id).clips;
  }

  clip(id: AssetId, name: string): THREE.AnimationClip {
    const c = this.get(id).clips.find((x) => x.name === name);
    if (!c) throw new Error(`Clip "${name}" not found on ${id}`);
    return c;
  }

  /** A clone of the model inside a holder group (D10: always SkeletonUtils.clone). */
  instance(id: AssetId, opts: InstanceOptions = {}): AssetInstance {
    const src = this.get(id);
    const model = SkeletonUtils.clone(src.scene);
    const scale = opts.scale ?? scaleOf(id);
    model.scale.setScalar(scale);
    if (opts.pivot !== 'raw') pivotOffset(id, scale, opts.keepPivot ?? false, model.position);
    const owned = opts.recolor ? applyRecolor(model, opts.recolor) : [];
    if (opts.castShadow !== undefined || opts.receiveShadow !== undefined) {
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          if (opts.castShadow !== undefined) o.castShadow = opts.castShadow;
          if (opts.receiveShadow !== undefined) o.receiveShadow = opts.receiveShadow;
        }
      });
    }
    const holder = new THREE.Group() as AssetInstance;
    holder.name = id;
    holder.add(model);
    holder.userData = { assetId: id, model, ownedMaterials: owned };
    return holder;
  }

  /** Static geometry for merging / instancing. Skinned meshes are excluded. */
  geometryParts(id: AssetId): GeometryPart[] {
    let parts = this.parts.get(id);
    if (parts) return parts;
    const scene = this.get(id).scene;
    scene.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
    parts = [];
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
      const geometry = toFloatGeometry(mesh.geometry);
      const matrix = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      parts!.push({ geometry, material: mats[0] as THREE.MeshStandardMaterial, matrix });
    });
    this.parts.set(id, parts);
    return parts;
  }

  /** Dispose an instance's own resources (recolour clones). Registry resources are kept. */
  static disposeInstance(inst: THREE.Object3D): void {
    const owned = (inst.userData as Partial<AssetInstance['userData']>).ownedMaterials;
    owned?.forEach((m) => m.dispose());
    // cloned skeletons own a bone texture once rendered
    const skeletons = new Set<THREE.Skeleton>();
    inst.traverse((o) => {
      const sk = (o as THREE.SkinnedMesh).isSkinnedMesh ? (o as THREE.SkinnedMesh).skeleton : null;
      if (sk) skeletons.add(sk);
    });
    skeletons.forEach((sk) => sk.dispose());
    inst.removeFromParent();
  }

  private normalise(id: AssetId, gltf: GLTF): LoadedAsset {
    const doubleSided = DOUBLE_SIDED_IDS.has(id);
    const cast = !NO_CAST(id);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((m) => canonical(m, doubleSided))
        : canonical(mesh.material, doubleSided);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;
    });
    return { id, gltf, scene: gltf.scene, clips: gltf.animations };
  }
}

/** Convert (possibly quantized) attributes to plain float32 POSITION + NORMAL for merging. */
function toFloatGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const arr = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      arr[i * 3] = a.getX(i);
      arr[i * 3 + 1] = a.getY(i);
      arr[i * 3 + 2] = a.getZ(i);
    }
    g.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  else {
    // normals may be quantized (int8/16 normalized) -> renormalise
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < n.count; i++) {
      v.fromBufferAttribute(n, i).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
  }
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  g.computeBoundingSphere();
  return g;
}
