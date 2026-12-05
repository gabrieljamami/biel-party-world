/**
 * Bake portraits and HUD icons with the game renderer (TDD §14.3, D11): render each subject into a
 * 256×256 viewport of the main canvas, copy it to a 2D canvas in the same task, store a blob URL.
 */
import * as THREE from 'three';
import type { AssetRegistry } from './AssetRegistry';
import type { AssetId } from './manifest.gen';
import { CharacterView } from '../players/CharacterView';
import type { ColorId } from '../config/palette';
import type { CharacterId } from '../config/characters';

/** Key of a baked portrait in Baked.portraits and (prefixed 'portrait:') in store.icons. */
export const portraitKey = (character: CharacterId, color: ColorId) => `${character}:${color}`;

const SIZE = 256;

export const ICON_IDS = [
  'Coin',
  'Star',
  'Star_Outline',
  'Heart',
  'Heart_Half',
  'Heart_Outline',
  'Thunder',
  'Key',
  'Gem_Pink',
  'Numbers_2',
  'Arrow',
] as const satisfies readonly AssetId[];

function frame(cam: THREE.PerspectiveCamera, obj: THREE.Object3D, pad = 1.15, dir = new THREE.Vector3(0, 0.15, 1)) {
  const box = new THREE.Box3().setFromObject(obj);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const dist = (sphere.radius * pad) / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2));
  cam.position.copy(sphere.center).addScaledVector(dir.normalize(), dist);
  cam.near = dist / 20;
  cam.far = dist * 4;
  cam.lookAt(sphere.center);
  cam.updateProjectionMatrix();
}

async function capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera): Promise<string> {
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const prevTarget = renderer.getRenderTarget();
  const size = renderer.getSize(new THREE.Vector2());
  const pr = renderer.getPixelRatio();
  renderer.setRenderTarget(null);
  renderer.setClearColor(0x000000, 0);
  renderer.setScissorTest(true);
  renderer.setScissor(0, 0, SIZE / pr, SIZE / pr);
  renderer.setViewport(0, 0, SIZE / pr, SIZE / pr);
  const shadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.render(scene, cam);
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const src = renderer.domElement;
  // viewport origin is bottom-left; drawImage source origin is top-left
  c.getContext('2d')!.drawImage(src, 0, src.height - SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
  renderer.shadowMap.enabled = shadows;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, size.x, size.y);
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.setRenderTarget(prevTarget);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  return blob ? URL.createObjectURL(blob) : c.toDataURL();
}

export interface Baked {
  /** by portraitKey(character, colour) */
  portraits: Record<string, string>;
  icons: Record<(typeof ICON_IDS)[number], string>;
}

export async function bakeAll(renderer: THREE.WebGLRenderer, reg: AssetRegistry, looks: { color: ColorId; character: CharacterId }[]): Promise<Baked> {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a9a6a', 1.6));
  const key = new THREE.DirectionalLight('#fff4e0', 2.2);
  key.position.set(2, 4, 5);
  scene.add(key);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const out = { portraits: {}, icons: {} } as Baked;

  for (const { color: c, character } of looks) {
    const v = new CharacterView(reg, c, { character });
    v.root.remove(v.blob);
    scene.add(v.root);
    v.update(0.3);
    v.root.updateMatrixWorld(true);
    // bust framing: upper part of the model
    const box = new THREE.Box3().setFromObject(v.model);
    const h = box.max.y - box.min.y;
    const center = new THREE.Vector3(0, box.min.y + h * 0.62, 0);
    cam.position.set(0.25, center.y + 0.15, 0).add(new THREE.Vector3(0, 0, h * 1.55));
    cam.lookAt(center);
    cam.near = 0.1;
    cam.far = 50;
    cam.updateProjectionMatrix();
    out.portraits[portraitKey(character, c)] = await capture(renderer, scene, cam);
    v.dispose();
  }

  for (const id of ICON_IDS) {
    if (!reg.isLoaded(id)) continue;
    const inst = reg.instance(id, { scale: 1, pivot: 'raw' });
    if (id === 'Arrow') inst.rotation.set(-0.3, 0, 0);
    else inst.rotation.y = id.startsWith('Numbers') ? 0 : -0.25;
    scene.add(inst);
    inst.updateMatrixWorld(true);
    frame(cam, inst, 1.05, new THREE.Vector3(0, 0.12, 1));
    out.icons[id] = await capture(renderer, scene, cam);
    scene.remove(inst);
  }
  return out;
}
