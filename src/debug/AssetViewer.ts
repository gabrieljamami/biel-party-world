/**
 * Asset viewer (/debug/assets.html): every manifest entry, orbit camera, clip dropdown,
 * bounds/pivot helpers, scale slider, FrontSide/DoubleSide toggle, and a grid-of-all mode.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AssetRegistry } from '../assets/AssetRegistry';
import { MANIFEST, ASSET_IDS, type AssetId } from '../assets/manifest.gen';
import { createRenderer, autoResize } from '../core/renderer';
import { createLightRig, skyTexture } from '../core/stage';
import { scaleOf } from '../config/scales';

const view = document.getElementById('view')!;
const side = document.getElementById('side')!;
const info = document.getElementById('info')!;

const renderer = createRenderer(view);
const scene = new THREE.Scene();
scene.background = skyTexture();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
camera.position.set(4, 4, 6);
autoResize(renderer, view, () => camera);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1, 0);
const rig = createLightRig(scene, 20);
rig.follow(new THREE.Vector3());

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: '#9bc47a', roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(40, 20, 0x335533, 0x557755);
grid.position.y = 0.002;
scene.add(grid);
const axes = new THREE.AxesHelper(1.5);
axes.position.y = 0.01;
scene.add(axes);

const reg = new AssetRegistry();
const root = new THREE.Group();
scene.add(root);
let mixer: THREE.AnimationMixer | null = null;
const mixers: THREE.AnimationMixer[] = [];
let current: AssetId | null = null;
let currentScale = 1;
let doubleSide = false;

const controlsDiv = document.createElement('div');
controlsDiv.innerHTML = `
  <div class="row"><button id="all">Show all (grid)</button></div>
  <div class="row">Clip: <select id="clip"></select></div>
  <div class="row">Scale: <input id="scale" type="range" min="0.05" max="2" step="0.01" value="1"/> <span id="scaleVal"></span></div>
  <div class="row"><label><input id="ds" type="checkbox"/> DoubleSide</label></div>
  <div class="row"><label><input id="raw" type="checkbox"/> raw pivot (no correction)</label></div>
  <hr/>`;
side.appendChild(controlsDiv);
const clipSel = controlsDiv.querySelector<HTMLSelectElement>('#clip')!;
const scaleIn = controlsDiv.querySelector<HTMLInputElement>('#scale')!;
const scaleVal = controlsDiv.querySelector<HTMLSpanElement>('#scaleVal')!;
const dsIn = controlsDiv.querySelector<HTMLInputElement>('#ds')!;
const rawIn = controlsDiv.querySelector<HTMLInputElement>('#raw')!;

const buttons = new Map<AssetId, HTMLButtonElement>();
for (const id of ASSET_IDS) {
  const b = document.createElement('button');
  b.className = 'item';
  b.textContent = `${id}${MANIFEST[id].clips.length ? ' ▶' : ''}`;
  b.onclick = () => void show(id);
  side.appendChild(b);
  buttons.set(id, b);
}

function clear() {
  mixers.forEach((m) => m.stopAllAction());
  mixers.length = 0;
  mixer = null;
  root.clear();
}

function applySide(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (m && doubleSide) {
      // viewer-only: clone so the registry material is untouched
      const c = m.clone();
      c.side = THREE.DoubleSide;
      (o as THREE.Mesh).material = c;
    }
  });
}

async function show(id: AssetId) {
  current = id;
  buttons.forEach((b, k) => b.classList.toggle('sel', k === id));
  await reg.preload([id]);
  clear();
  const inst = reg.instance(id, { scale: currentScale, pivot: rawIn.checked ? 'raw' : 'ground' });
  applySide(inst);
  // tile-center pieces: lift so the bottom sits on the ground
  if (String(MANIFEST[id].pivot).startsWith('tile-center')) inst.position.y = currentScale;
  root.add(inst);
  root.add(new THREE.BoxHelper(inst, 0xffcc00));
  clipSel.innerHTML = '';
  const clips = reg.clips(id);
  if (clips.length) {
    mixer = new THREE.AnimationMixer(inst);
    mixers.push(mixer);
    for (const c of clips) {
      const o = document.createElement('option');
      o.value = o.textContent = c.name;
      clipSel.appendChild(o);
    }
    playClip(clips.find((c) => /Idle|Flying/.test(c.name))?.name ?? clips[0]!.name);
  }
  const e = MANIFEST[id];
  info.textContent =
    `${id}  (${e.category})\npivot: ${e.pivot}   tris: ${e.triangles}\n` +
    `bounds min ${e.bounds.min.join(', ')}\n       max ${e.bounds.max.join(', ')}\n` +
    `materials: ${e.materials.join(', ')}\nclips: ${e.clips.join(', ') || '—'}\n` +
    `scales.ts: ${id}: ${currentScale},`;
  const h = (e.bounds.max[1] - e.bounds.min[1]) * currentScale;
  controls.target.set(0, Math.max(0.5, h / 2), 0);
}

function playClip(name: string) {
  if (!mixer || !current) return;
  mixer.stopAllAction();
  clipSel.value = name;
  mixer.clipAction(reg.clip(current, name)).reset().play();
}

async function showAll() {
  current = null;
  buttons.forEach((b) => b.classList.remove('sel'));
  await reg.preload(ASSET_IDS);
  clear();
  const cols = 11;
  ASSET_IDS.forEach((id, i) => {
    const inst = reg.instance(id, { scale: scaleOf(id) });
    if (String(MANIFEST[id].pivot).startsWith('tile-center')) inst.position.y = 1;
    inst.position.x += (i % cols) * 5 - cols * 2.5;
    inst.position.z += Math.floor(i / cols) * 5 - 20;
    root.add(inst);
    const clips = reg.clips(id);
    if (clips.length) {
      const m = new THREE.AnimationMixer(inst);
      m.clipAction(clips[0]!).play();
      mixers.push(m);
    }
  });
  camera.position.set(0, 45, 45);
  controls.target.set(0, 0, 0);
  rig.setBounds(40);
  info.textContent = `All ${ASSET_IDS.length} models`;
}

clipSel.onchange = () => playClip(clipSel.value);
scaleIn.oninput = () => {
  currentScale = Number(scaleIn.value);
  scaleVal.textContent = String(currentScale);
  if (current) void show(current);
};
dsIn.onchange = () => {
  doubleSide = dsIn.checked;
  if (current) void show(current);
};
rawIn.onchange = () => current && void show(current);
controlsDiv.querySelector<HTMLButtonElement>('#all')!.onclick = () => void showAll();

const timer = new THREE.Timer();
timer.connect(document);
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);
  for (const m of mixers) m.update(dt);
  controls.update();
  renderer.render(scene, camera);
});

// automation hooks (Playwright)
Object.assign(window, {
  __viewer: {
    show: (id: AssetId, scale = 1) => {
      currentScale = scale;
      return show(id);
    },
    showAll,
    playClip,
    camera,
    controls,
    count: () => root.children.length,
  },
});
void show('Character');
