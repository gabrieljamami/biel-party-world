import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createCrab, stepCrab, crabResult, laneZ, CS2, CS2_HALF_Z, type CrabState } from './logic';
import { crabCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { NpcView } from '../../players/CharacterView';
import { InstancedProp } from '../../assets/InstancedProp';
import { Bursts } from '../kit/Fx';
import { STEP } from '../../core/Loop';

const CRAB_SCALE = 0.55;

class CrabStampede {
  readonly s: CrabState;
  private root = new THREE.Group();
  private floor: ReturnType<typeof buildFloor>;
  private pool: NpcView[] = [];
  private fences: InstancedProp;
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createCrab(
      players.map((p) => p.slot),
      ctx.teams,
    );
    this.floor = buildFloor(assets, 7, 5, 2);
    this.root.add(this.floor.group);
    // fences along the back and front edges (crabs come in from the open sides)
    this.fences = new InstancedProp(assets, 'Fence_Middle', 14, {});
    const m = new THREE.Matrix4();
    let n = 0;
    for (const z of [-CS2_HALF_Z - 0.3, CS2_HALF_Z + 0.3]) {
      for (let k = 0; k < 7; k++) {
        InstancedProp.compose(m, -6 + k * 2, 0, z, 0, 1);
        this.fences.setMatrixAt(n++, m);
      }
    }
    this.fences.setCount(n);
    this.fences.commit();
    this.root.add(this.fences.group);
    for (let i = 0; i < CS2.maxCrabs; i++) {
      const c = new NpcView(assets, 'Crab', CRAB_SCALE);
      void c.playClip('Walk');
      c.root.visible = false;
      this.root.add(c.root);
      this.pool.push(c);
    }
    this.bursts = new Bursts(this.root, '#ffffff');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, CS2.halfX + 1, CS2_HALF_Z + 0.5, 55);
    ctx.setTimer(CS2.durationTicks / 60);
    this.scores();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.outAt[i]! < 0 ? 'vivo' : 'fora'));
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepCrab(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    this.ctx.setTimer((CS2.durationTicks - this.s.tick) * STEP);
  }

  render(dt: number, alpha: number): void {
    for (const e of this.s.events) {
      if (e.kind === 'out') {
        const b = this.s.bodies[this.s.slots.indexOf(e.slot)]!;
        this.ctx.audio.play('hurt');
        this.ctx.shake(0.3);
        this.bursts.spawn(b.x, 0.8, b.z, 1.2, 0.35);
        this.scores();
      } else this.ctx.audio.play('drum', { volume: 0.4 });
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, this.ctx.audio);
    const a = this.started ? alpha : 0;
    this.pool.forEach((v, i) => {
      const c = this.s.crabs[i];
      v.root.visible = !!c;
      // pause the mixers of hidden crabs (TDD §15.6)
      if (!c) return;
      v.root.position.set(c.x + c.dir * c.speed * (a / 60), 0, laneZ(c.lane));
      v.root.rotation.y = 0;
      v.update(dt * (c.speed / 4.5));
    });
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
    return crabResult(this.s, this.ctx.teams);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.pool.forEach((c) => c.dispose());
    this.fences.dispose();
    this.floor.dispose();
    this.bursts.dispose();
    this.root.removeFromParent();
  }
}

export const crabStampede: MinigameDef = {
  id: 'crab-stampede',
  title: 'Estouro de Caranguejos',
  formats: ['2v2'],
  instructions: 'Os caranguejos atravessam as faixas em disparada. Troque de faixa ou pule por cima. O time com mais sobreviventes vence; o jogo acaba quando só sobra um jogador (ou um time)!',
  controls: { move: 'correr', a: 'pular', c: 'agarrar' },
  durationSec: 40,
  assets: [...ARENA_TILES_TALL, 'Crab', 'Fence_Middle'],
  create: (ctx) => new CrabStampede(ctx),
  cpuPolicy: (view, slot, d, rng) => crabCpu(view as CrabState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(crabStampede);
