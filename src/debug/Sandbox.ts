/**
 * M1 test scene (/debug/sandbox.html): 4 recoloured bunnies on a tile floor, each driven by its
 * own input slot (P1 WASD+Space, P2 Arrows+Enter, P3/P4 first two gamepads), run/jump with KinematicBody.
 */
import * as THREE from 'three';
import { AssetRegistry } from '../assets/AssetRegistry';
import { createRenderer, autoResize } from '../core/renderer';
import { createLightRig, skyTexture } from '../core/stage';
import { InputManager } from '../core/InputManager';
import { Loop } from '../core/Loop';
import { CharacterView } from '../players/CharacterView';
import { SLOT_COLORS } from '../config/palette';
import { makeBody, stepBody, separateBodies, moveToWorld, type Body } from '../minigames/kit/physics';
import { Interp } from '../minigames/kit/Interp';

const stage = document.getElementById('stage')!;
const hint = document.getElementById('hint')!;
const renderer = createRenderer(stage);
const scene = new THREE.Scene();
scene.background = skyTexture();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 300);
camera.position.set(0, 18, 15);
camera.lookAt(0, 0, 0);
autoResize(renderer, stage, () => camera);
const rig = createLightRig(scene, 14);

const reg = new AssetRegistry();
await reg.preload(['Character', 'Cube_Grass_Single', 'Star', 'Fruit', 'Heart']);

// floor: 8x8 tiles at y=-1 (top surface at 0)
for (let x = -4; x < 4; x++)
  for (let z = -4; z < 4; z++) {
    const t = reg.instance('Cube_Grass_Single');
    t.position.set(x * 2 + 1, -1, z * 2 + 1);
    scene.add(t);
  }

const input = new InputManager();
input.bind(0, { kind: 'kb', layout: 0 });
input.bind(1, { kind: 'kb', layout: 1 });
input.bind(2, { kind: 'pad', index: 0 });
input.bind(3, { kind: 'pad', index: 1 });

interface P {
  view: CharacterView;
  body: Body;
  interp: Interp;
  wasGrounded: boolean;
}
const players: P[] = SLOT_COLORS.slice(0, 4).map((c, i) => {
  const view = new CharacterView(reg, c);
  scene.add(view.root);
  const body = makeBody(-3 + i * 2, 0);
  const interp = new Interp();
  interp.snap(body.x, body.y, body.z);
  return { view, body, interp, wasGrounded: true };
});

const floor = (x: number, z: number) => (Math.abs(x) <= 8 && Math.abs(z) <= 8 ? 0 : null);

const loop = new Loop(renderer, {
  fixedUpdate(step) {
    input.sample(loop.tick);
    players.forEach((p, i) => {
      const inp = input.get(i);
      const [mx, mz] = moveToWorld(inp.move.x, inp.move.y);
      stepBody(p.body, mx, mz, inp.a.pressed, step, { floor });
      if (!p.body.alive) {
        Object.assign(p.body, makeBody(0, 0, 4));
        p.interp.snap(0, 4, 0);
      }
    });
    separateBodies(players.map((p) => p.body));
    players.forEach((p) => p.interp.push(p.body.x, p.body.y, p.body.z));
  },
  frameUpdate(dt, alpha) {
    for (const p of players) {
      const v = p.view;
      v.root.position.set(p.interp.x(alpha), p.interp.y(alpha), p.interp.z(alpha));
      const speed = Math.hypot(p.body.vx, p.body.vz);
      if (!p.body.grounded) v.play('jumpAir', { fade: 0.1 });
      else if (speed > 0.5) v.play('run', { timeScale: Math.min(1.4, Math.max(0.8, speed / 6)) });
      else v.play('idle');
      if (p.body.grounded && !p.wasGrounded) v.squash = 0.85;
      p.wasGrounded = p.body.grounded;
      v.squash += (1 - v.squash) * Math.min(1, dt * 14);
      v.setYawTarget(p.body.facing, dt);
      v.blob.position.y = 0.02 - p.body.y + Math.max(0, floor(p.body.x, p.body.z) ?? -100);
      v.update(dt);
    }
    rig.follow(new THREE.Vector3());
    hint.textContent = `P1 WASD + Space · P2 Arrows + Enter · P3/P4 gamepads\nfps ${loop.fps.toFixed(0)} · calls ${renderer.info.render.calls} · pads ${input.connectedPads().join(',') || 'none'}`;
  },
  render() {
    renderer.render(scene, camera);
  },
});
loop.start();
Object.assign(window, { __sandbox: { players, camera, input } });
