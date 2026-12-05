import * as THREE from 'three';

/** Sky gradient background (TDD §10.3). Shared texture. */
let skyTex: THREE.CanvasTexture | null = null;
export function skyTexture(): THREE.CanvasTexture {
  if (skyTex) return skyTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#4FA8EC');
  g.addColorStop(0.55, '#9ED3F7');
  g.addColorStop(1, '#FFF6E6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  skyTex = new THREE.CanvasTexture(c);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  return skyTex;
}

export interface LightRig {
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  /** Move the shadow frustum to follow a focus point (texel-snapped). */
  follow(focus: THREE.Vector3): void;
  setBounds(half: number): void;
  /** frees the shadow map (call when the scene goes away) */
  dispose(): void;
}

const SUN_DIR = new THREE.Vector3(-0.5, 1, 0.35).normalize();

/** Options › Performance mode (TDD §19.3): smaller shadow maps, no blob shadows. Applies to rigs made afterwards. */
export const quality = { shadowMax: 2048, blobs: true };

export function setPerformanceMode(on: boolean): void {
  quality.shadowMax = on ? 1024 : 2048;
  quality.blobs = !on;
  if (blobMat) blobMat.visible = quality.blobs;
}

export function createLightRig(scene: THREE.Scene, half = 18, mapSize = 2048): LightRig {
  const hemi = new THREE.HemisphereLight('#cfe8ff', '#a3b86c', 1.2);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4);
  sun.castShadow = true;
  mapSize = Math.min(mapSize, quality.shadowMax);
  sun.shadow.mapSize.set(mapSize, mapSize);
  sun.shadow.normalBias = 0.03;
  sun.shadow.bias = -0.0002;
  sun.shadow.radius = 3;
  const cam = sun.shadow.camera;
  cam.near = 1;
  cam.far = 80;
  scene.add(sun, sun.target);
  let texel = (half * 2) / mapSize;
  const setBounds = (h: number) => {
    cam.left = -h;
    cam.right = h;
    cam.top = h;
    cam.bottom = -h;
    cam.updateProjectionMatrix();
    texel = (h * 2) / mapSize;
  };
  setBounds(half);
  const snapped = new THREE.Vector3();
  const follow = (focus: THREE.Vector3) => {
    snapped.set(Math.round(focus.x / texel) * texel, Math.round(focus.y / texel) * texel, Math.round(focus.z / texel) * texel);
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(SUN_DIR, 40);
    sun.target.updateMatrixWorld();
  };
  follow(new THREE.Vector3());
  const dispose = () => {
    sun.dispose();
    hemi.dispose();
    sun.removeFromParent();
    sun.target.removeFromParent();
    hemi.removeFromParent();
  };
  return { hemi, sun, follow, setBounds, dispose };
}

/** Radial-gradient blob shadow texture (TDD §10.2). */
let blobMat: THREE.MeshBasicMaterial | null = null;
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
export function createBlobShadow(size = 1.1): THREE.Mesh {
  if (!blobMat) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    blobMat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
    blobMat.visible = quality.blobs;
  }
  const m = new THREE.Mesh(blobGeo, blobMat);
  m.scale.setScalar(size);
  m.renderOrder = 1;
  return m;
}
