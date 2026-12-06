import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createSpike, stepSpike, spikeResult, SF, tileCenter, aliveCount, type SpikeState } from './logic';
import { spikeCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import { Bursts } from '../kit/Fx';

const CLIP = 0.542;
const PLATE = '#7d8a9c';

class SpikeFloor {
  readonly s: SpikeState;
  private root = new THREE.Group();
  private floor: ReturnType<typeof buildFloor>;
  private traps: { inst: AssetInstance; mixer: THREE.AnimationMixer; action: THREE.AnimationAction; plate: THREE.MeshStandardMaterial }[] = [];
  private warn: THREE.InstancedMesh;
  /** a warning covers the whole 2×2 square (not just the plate in its middle) */
  private warnMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false });
  private warnGeo = new THREE.PlaneGeometry(SF.tile * 0.99, SF.tile * 0.99).rotateX(-Math.PI / 2);
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;
  private t = 0;
  private m = new THREE.Matrix4();
  private col = new THREE.Color();

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createSpike(players.map((p) => p.slot));
    this.floor = buildFloor(assets, SF.n, SF.n, 2);
    this.root.add(this.floor.group);
    const clip = assets.clip('Hazard_SpikeTrap', 'SpikeTrap_Activate');
    for (let i = 0; i < SF.n * SF.n; i++) {
      // flat plates don't need to cast shadows: saves ~72 shadow-pass draw calls (TDD §19)
      const inst = assets.instance('Hazard_SpikeTrap', { scale: 0.98, castShadow: false });
      const c = tileCenter(i);
      inst.position.set(c.x, -0.06, c.z);
      // own plate material per tile: it turns red while that tile is about to fire
      const plate = new THREE.MeshStandardMaterial({ color: PLATE, roughness: 0.8 });
      inst.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((m) => (m.name === 'Red' ? plate : m));
        else if (mesh.material.name === 'Red') mesh.material = plate;
      });
      this.root.add(inst);
      const mixer = new THREE.AnimationMixer(inst);
      const action = mixer.clipAction(clip);
      action.play();
      action.paused = true;
      action.time = 0;
      mixer.update(0);
      this.traps.push({ inst, mixer, action, plate });
    }
    this.warn = new THREE.InstancedMesh(this.warnGeo, this.warnMat, SF.n * SF.n);
    this.warn.frustumCulled = false;
    this.warn.renderOrder = 2;
    for (let i = 0; i < SF.n * SF.n; i++) this.warn.setColorAt(i, this.col.set('#ffffff'));
    this.root.add(this.warn);
    this.bursts = new Bursts(this.root, '#ffffff');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, SF.n, SF.n, 60);
    ctx.setTimer(-1);
    this.updateScores();
  }

  private updateScores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.outAt[i]! < 0 ? 'vivo' : 'fora'));
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepSpike(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    for (const e of this.s.events) {
      if (e.kind === 'out') {
        this.ctx.audio.play('hurt');
        this.ctx.shake(0.3);
        const i = this.s.slots.indexOf(e.slot);
        const b = this.s.bodies[i]!;
        this.bursts.spawn(b.x, 1, b.z, 1.4, 0.4);
        void this.ctx.players[i]!.view.play('dazed', { once: true, hold: true });
        this.updateScores();
      } else this.ctx.audio.play('tick');
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, this.ctx.audio);
    // tiles: telegraph flash + spike clip driven from logic time
    const blink = Math.sin(this.t * 22) > 0;
    let fired = false;
    this.s.tiles.forEach((tile, i) => {
      const c = tileCenter(i);
      const tr = this.traps[i]!;
      if (tile.phase === 2) {
        const k = 1 - tile.t / SF.activeTicks;
        tr.action.time = Math.min(CLIP - 0.001, k * CLIP * 1.6 < CLIP * 0.5 ? k * CLIP * 1.6 : CLIP * 0.5 + (k - 0.3125) * CLIP * 0.73);
        if (tile.t === SF.activeTicks - 1) fired = true;
      } else tr.action.time = 0;
      tr.mixer.update(0);
      // warning: the whole square goes solid red, pulsing faster as the spikes get close
      const show = tile.phase === 1;
      this.m.makeScale(show ? 1 : 0.0001, 1, show ? 1 : 0.0001).setPosition(c.x, 0.12, c.z);
      this.warn.setMatrixAt(i, this.m);
      if (show) {
        const late = tile.t <= 30;
        const pulse = late ? (blink ? 1 : 0.55) : 0.8 + 0.2 * Math.sin(this.t * 9);
        this.warn.setColorAt(i, this.col.set('#ff1a10').multiplyScalar(pulse));
        tr.plate.color.set('#ff1a10');
        tr.plate.emissive.set('#ff1a10');
        tr.plate.emissiveIntensity = 0.35 + 0.45 * pulse;
      } else if (tile.phase === 2) {
        tr.plate.color.set('#b3261e');
        tr.plate.emissiveIntensity = 0.15;
      } else {
        tr.plate.color.set(PLATE);
        tr.plate.emissiveIntensity = 0;
      }
    });
    if (fired) this.ctx.audio.play('dieHit', { volume: 0.5 });
    this.warn.instanceMatrix.needsUpdate = true;
    if (this.warn.instanceColor) this.warn.instanceColor.needsUpdate = true;
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => {
      if (this.s.outAt[i]! >= 0) {
        const v = this.ctx.players[i]!.view;
        v.root.position.set(b.x, Math.max(0, v.root.position.y), b.z);
        v.update(dt);
        return;
      }
      this.views[i]!.render(b, dt, this.started ? alpha : 1, null, isHeld(this.s.grab, i));
    });
    void aliveCount;
  }

  isFinished(): boolean {
    return this.s.finished;
  }
  getResult() {
    return spikeResult(this.s);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.traps.forEach((t) => {
      t.mixer.stopAllAction();
      t.mixer.uncacheRoot(t.inst);
      AssetRegistry.disposeInstance(t.inst);
    });
    this.floor.dispose();
    this.warn.dispose();
    this.warnGeo.dispose();
    this.warnMat.dispose();
    this.traps.forEach((t) => t.plate.dispose());
    this.bursts.dispose();
    this.root.removeFromParent();
  }
}

export const spikeFloorFrenzy: MinigameDef = {
  id: 'spike-floor-frenzy',
  title: 'Chão de Espinhos',
  formats: ['ffa'],
  instructions: 'Os quadrados ficam vermelhos e os espinhos sobem. Saia de cima, ou pule no último segundo. O último de pé vence!',
  controls: { move: 'correr', a: 'pular', c: 'agarrar' },
  durationSec: 50,
  assets: [...ARENA_TILES_TALL, 'Hazard_SpikeTrap'],
  create: (ctx) => new SpikeFloor(ctx),
  cpuPolicy: (view, slot, d, rng) => spikeCpu(view as SpikeState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(spikeFloorFrenzy);
