/**
 * People viewer (/debug/people.html): every playable character side by side, orbit camera,
 * clip dropdown, colour dropdown, camera presets. URL: ?cam=full|head|side|back&clip=Idle&color=blue&pause=1
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AssetRegistry } from '../assets/AssetRegistry';
import { createRenderer, autoResize } from '../core/renderer';
import { createLightRig, skyTexture } from '../core/stage';
import { CharacterView } from '../players/CharacterView';
import { CHARACTER_IDS, CHARACTERS, type CharacterId } from '../config/characters';
import { SLOT_COLORS, type ColorId } from '../config/palette';

const params = new URLSearchParams(location.search);
const view = document.getElementById('view')!;
const ui = document.getElementById('ui')!;

const renderer = createRenderer(view);
const scene = new THREE.Scene();
scene.background = skyTexture();
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
autoResize(renderer, view, () => camera);
const controls = new OrbitControls(camera, renderer.domElement);
const rig = createLightRig(scene, 10);
rig.follow(new THREE.Vector3());

const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#9bc47a', roughness: 1 }));
ground.receiveShadow = true;
scene.add(ground);

const reg = new AssetRegistry();
await reg.preload([...new Set(CHARACTER_IDS.map((c) => CHARACTERS[c].asset)), 'Star', 'Fruit', 'Heart']);

const SPACING = 2.2;
let color = (params.get('color') as ColorId) ?? 'blue';
let clip = params.get('clip') ?? 'Idle';
let views: CharacterView[] = [];

function build() {
  views.forEach((v) => v.dispose());
  views = CHARACTER_IDS.map((id: CharacterId, i) => {
    const v = new CharacterView(reg, color, { character: id });
    v.root.position.x = (i - (CHARACTER_IDS.length - 1) / 2) * SPACING;
    scene.add(v.root);
    v.playClip(clip);
    return v;
  });
}

const CAMS: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
  full: { pos: [0, 2.2, 7.5], target: [0, 0.8, 0] },
  head: { pos: [0, 1.45, 3.2], target: [0, 1.15, 0] },
  side: { pos: [4.5, 1.6, 0], target: [0, 1.0, 0] },
  back: { pos: [1.5, 2.0, -5.5], target: [0, 1.0, 0] },
  top: { pos: [0, 6, 2.5], target: [0, 1.0, 0] },
};
/** Close-ups frame one character: ?focus=<id> (default: the last one). */
const focusId = (params.get('focus') as CharacterId) ?? CHARACTER_IDS[CHARACTER_IDS.length - 1]!;
function setCam(name: string) {
  const c = CAMS[name] ?? CAMS.full!;
  const dx = name === 'full' ? 0 : (CHARACTER_IDS.indexOf(focusId) - (CHARACTER_IDS.length - 1) / 2) * SPACING;
  camera.position.set(c.pos[0] + dx, c.pos[1], c.pos[2]);
  controls.target.set(c.target[0] + dx, c.target[1], c.target[2]);
  controls.update();
}

ui.innerHTML = `
  Clip <select id="clip"></select>
  Cor <select id="color">${SLOT_COLORS.map((c) => `<option ${c === color ? 'selected' : ''}>${c}</option>`).join('')}</select>
  ${Object.keys(CAMS).map((c) => `<button data-cam="${c}">${c}</button>`).join('')}
  <label><input id="pause" type="checkbox" ${params.get('pause') ? 'checked' : ''}/> pausa</label>`;
const clipSel = ui.querySelector<HTMLSelectElement>('#clip')!;
for (const c of reg.clips('Character')) clipSel.add(new Option(c.name, c.name, false, c.name === clip));
clipSel.onchange = () => {
  clip = clipSel.value;
  views.forEach((v) => v.playClip(clip, { fade: 0 }));
};
ui.querySelector<HTMLSelectElement>('#color')!.onchange = (e) => {
  color = (e.target as HTMLSelectElement).value as ColorId;
  build();
};
ui.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((b) => (b.onclick = () => setCam(b.dataset.cam!)));
const pauseBox = ui.querySelector<HTMLInputElement>('#pause')!;

build();
setCam(params.get('cam') ?? 'full');
// a fixed time into the clip for repeatable screenshots
const t0 = Number(params.get('t') ?? 0.3);
views.forEach((v) => v.update(t0));

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!pauseBox.checked) views.forEach((v) => v.update(dt));
  else views.forEach((v) => v.update(0));
  controls.update();
  renderer.render(scene, camera);
});
(window as unknown as { __ready: boolean }).__ready = true;
