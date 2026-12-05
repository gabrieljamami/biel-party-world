import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createDigit, stepDigit, digitResult, tileCenter, DR, DR_HALF_X, DR_HALF_Z, type DigitState } from './logic';
import { digitCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import type { AssetId } from '../../assets/manifest.gen';

const NUMBERS = Array.from({ length: 10 }, (_, d) => `Numbers_${d}` as AssetId);

class DigitRecall {
  readonly s: DigitState;
  private root = new THREE.Group();
  private floor: ReturnType<typeof buildFloor>;
  private labels: AssetInstance[] = [];
  private big: AssetInstance[] = [];
  private glow: THREE.InstancedMesh;
  private glowGeo = new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2);
  private glowMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false });
  private flash = new Array<{ color: string; t: number }>(10).fill({ color: '#fff', t: 0 });
  private views: BodyView[];
  private started = false;
  private col = new THREE.Color();
  private m = new THREE.Matrix4();
  private t = 0;
  private bigShown = -1;
  private bigT = 0;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createDigit(
      players.map((p) => p.slot),
      ctx.rng,
    );
    this.floor = buildFloor(assets, DR.cols, 3, 2);
    this.root.add(this.floor.group);
    for (let d = 0; d < 10; d++) {
      const c = tileCenter(d);
      const lab = assets.instance(NUMBERS[d]!, { scale: 0.75, pivot: 'raw', castShadow: false });
      lab.position.set(c.x, 0.06, c.z);
      lab.rotation.x = -Math.PI / 2;
      this.root.add(lab);
      this.labels.push(lab);
      const big = assets.instance(NUMBERS[d]!, { scale: 2.6, pivot: 'raw' });
      big.position.set(0, 4.2, -DR_HALF_Z - 1.5);
      big.visible = false;
      this.root.add(big);
      this.big.push(big);
    }
    this.glow = new THREE.InstancedMesh(this.glowGeo, this.glowMat, 10);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 2;
    for (let d = 0; d < 10; d++) this.glow.setColorAt(d, this.col.set('#ffffff'));
    this.root.add(this.glow);
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, DR_HALF_X + 0.5, DR_HALF_Z + 2.5, 50, new THREE.Vector3(0, 1.5, -1));
    ctx.setTimer(-1);
    this.scores();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => {
      const p = this.s.players[i]!;
      const status = this.s.phase === 'input' ? (p.failed ? ' ✗' : p.doneAt >= 0 ? ' ✓' : ` ${p.progress}/${this.s.seq.length}`) : '';
      out[slot] = `${p.score}${status}`;
    });
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepDigit(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    this.ctx.setTimer(this.s.phase === 'input' ? this.s.timer / 60 : -1);
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    const a = this.ctx.audio;
    for (const e of this.s.events) {
      if (e.kind === 'flash') {
        a.play('count', { pitch: 0.8 + e.tile * 0.06 });
        this.flash[e.tile] = { color: '#FFD23F', t: 0.75 };
        this.bigShown = e.tile;
        this.bigT = 0.75;
      } else if (e.kind === 'good') {
        a.play('blip');
        this.flash[e.tile] = { color: '#3DBE5A', t: 0.4 };
      } else if (e.kind === 'bad') {
        a.play('back');
        this.flash[e.tile] = { color: '#E8453C', t: 0.6 };
      } else if (e.kind === 'done') a.play('star');
      else if (e.kind === 'phase') a.play(e.phase === 'input' ? 'go' : 'whoosh');
    }
    if (this.s.events.length) this.scores();
    this.s.events.length = 0;
    this.bigT -= dt;
    this.big.forEach((b, d) => {
      b.visible = d === this.bigShown && this.bigT > 0;
      if (b.visible) b.rotation.y = Math.sin(this.t * 3) * 0.2;
    });
    for (let d = 0; d < 10; d++) {
      const f = this.flash[d]!;
      if (f.t > 0) f.t -= dt;
      const c = tileCenter(d);
      const on = f.t > 0;
      this.m.makeScale(on ? 1 : 1e-4, 1, on ? 1 : 1e-4).setPosition(c.x, 0.04, c.z);
      this.glow.setMatrixAt(d, this.m);
      if (on) this.glow.setColorAt(d, this.col.set(f.color));
    }
    this.glow.instanceMatrix.needsUpdate = true;
    if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
    grabSounds(this.s.grab, this.ctx.audio);
    this.s.bodies.forEach((b, i) => this.views[i]!.render(b, dt, this.started ? alpha : 1, null, isHeld(this.s.grab, i)));
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return digitResult(this.s);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    [...this.labels, ...this.big].forEach((l) => AssetRegistry.disposeInstance(l));
    this.floor.dispose();
    this.glow.dispose();
    this.glowGeo.dispose();
    this.glowMat.dispose();
    this.root.removeFromParent();
  }
}

export const digitRecall: MinigameDef = {
  id: 'digit-recall',
  title: 'Memória de Números',
  formats: ['ffa'],
  instructions: 'Veja os números piscarem e depois pare nos ladrilhos certos, na mesma ordem. Pare em cima de um ladrilho para registrá-lo.',
  controls: { move: 'andar até o ladrilho e parar', c: 'agarrar' },
  durationSec: 60,
  assets: [...ARENA_TILES_TALL, ...NUMBERS],
  create: (ctx) => new DigitRecall(ctx),
  cpuPolicy: (view, slot, d, rng) => digitCpu(view as DigitState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(digitRecall);
