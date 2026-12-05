import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createSaw, stepSaw, sawResult, SAW, type SawState } from './logic';
import { sawCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import { Bursts } from '../kit/Fx';

class SawHop {
  readonly s: SawState;
  private root = new THREE.Group();
  private floor: ReturnType<typeof buildFloor>;
  private arms: THREE.Group[] = [];
  private blades: AssetInstance[] = [];
  private own: { geo: THREE.BufferGeometry[]; mat: THREE.Material[] } = { geo: [], mat: [] };
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createSaw(
      players.map((p) => p.slot),
      ctx.rng,
    );
    this.floor = buildFloor(assets, 6, 6, 2, ['0,0', '5,0', '0,5', '5,5']);
    this.root.add(this.floor.group);
    const barGeo = new THREE.BoxGeometry(SAW.armLen - SAW.hub, 0.25, 0.3).translate((SAW.armLen + SAW.hub) / 2, 0.35, 0);
    const barMat = new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.8 });
    const hubGeo = new THREE.CylinderGeometry(SAW.hub, SAW.hub * 1.1, 1.2, 20).translate(0, 0.6, 0);
    const hubMat = new THREE.MeshStandardMaterial({ color: '#8a8f99', roughness: 0.7 });
    this.own.geo.push(barGeo, hubGeo);
    this.own.mat.push(barMat, hubMat);
    const hub = new THREE.Mesh(hubGeo, hubMat);
    hub.castShadow = hub.receiveShadow = true;
    this.root.add(hub);
    for (let k = 0; k < 2; k++) {
      const arm = new THREE.Group();
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.castShadow = true;
      arm.add(bar);
      for (const r of [2.2, 4.3, 6.4]) {
        const blade = assets.instance('Hazard_Saw', { scale: 0.6, pivot: 'raw' });
        blade.position.set(r, 0.42, 0);
        blade.rotation.set(-Math.PI / 2, 0, 0);
        arm.add(blade);
        this.blades.push(blade);
      }
      arm.visible = k === 0;
      this.root.add(arm);
      this.arms.push(arm);
    }
    this.bursts = new Bursts(this.root, '#ffffff');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, 7, 7, 60);
    ctx.setTimer(-1);
    this.scores();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.outAt[i]! < 0 ? 'de pé' : 'fora'));
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepSaw(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
  }

  render(dt: number, alpha: number): void {
    for (const e of this.s.events) {
      if (e.kind === 'out') {
        const i = this.s.slots.indexOf(e.slot);
        const b = this.s.bodies[i]!;
        this.ctx.audio.play('hurt');
        this.ctx.shake(0.35);
        this.bursts.spawn(b.x, 0.8, b.z, 1.3, 0.35);
        this.scores();
      } else {
        this.ctx.audio.play('whoosh');
        this.arms[1]!.visible = true;
      }
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, this.ctx.audio);
    const ang = this.s.angle + this.s.omega * this.s.dir * (this.started ? alpha / 60 : 0);
    this.arms.forEach((arm, k) => (arm.rotation.y = -(ang + k * Math.PI)));
    for (const b of this.blades) b.rotation.z -= dt * (8 + this.s.omega * 4) * this.s.dir;
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => {
      const out = this.s.outAt[i]! >= 0;
      this.views[i]!.render(b, dt, this.started ? alpha : 1, out ? 'dazed' : null, isHeld(this.s.grab, i));
    });
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return sawResult(this.s);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.blades.forEach((b) => AssetRegistry.disposeInstance(b));
    this.floor.dispose();
    this.bursts.dispose();
    this.own.geo.forEach((g) => g.dispose());
    this.own.mat.forEach((m) => m.dispose());
    this.root.removeFromParent();
  }
}

export const sawHop: MinigameDef = {
  id: 'saw-hop',
  title: 'Pula-Serra',
  formats: ['ffa'],
  instructions: 'Braços de serra giram pela plataforma cada vez mais rápido. Pule por cima deles. O último de pé vence!',
  controls: { move: 'correr', a: 'pular', c: 'agarrar' },
  durationSec: 60,
  assets: [...ARENA_TILES_TALL, 'Hazard_Saw'],
  create: (ctx) => new SawHop(ctx),
  cpuPolicy: (view, slot, d, rng) => sawCpu(view as SawState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(sawHop);
