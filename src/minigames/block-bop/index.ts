import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createBlockBop, stepBlockBop, blockBopResult, BB, cellPos, type BlockBopState, type BlockKind } from './logic';
import { blockBopCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { InstancedProp } from '../../assets/InstancedProp';
import { Bursts } from '../kit/Fx';
import { STEP } from '../../core/Loop';

class BlockBop {
  readonly s: BlockBopState;
  private root = new THREE.Group();
  private floor: ReturnType<typeof buildFloor>;
  private props: Record<BlockKind, InstancedProp>;
  private coins: InstancedProp;
  private pops: { x: number; z: number; t: number }[] = [];
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;
  private m = new THREE.Matrix4();
  private t = 0;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createBlockBop(
      players.map((p) => p.slot),
      ctx.rng,
    );
    this.floor = buildFloor(assets, 7, 5, 2);
    this.root.add(this.floor.group);
    this.props = {
      q: new InstancedProp(assets, 'Cube_Question', 15, { scale: BB.half, pivot: 'center' }),
      ex: new InstancedProp(assets, 'Cube_Exclamation', 15, { scale: BB.half, pivot: 'center' }),
      crate: new InstancedProp(assets, 'Cube_Crate', 15, { scale: BB.half, pivot: 'center' }),
    };
    for (const p of Object.values(this.props)) this.root.add(p.group);
    this.coins = new InstancedProp(assets, 'Coin', 20, { scale: 0.35, pivot: 'center' });
    this.root.add(this.coins.group);
    this.bursts = new Bursts(this.root, '#c98b4a');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, BB.halfX + 0.5, BB.halfZ + 1, 52, new THREE.Vector3(0, 1.2, 0));
    ctx.setTimer(BB.durationTicks / 60);
    this.scores();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.scores[i]!));
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepBlockBop(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    this.ctx.setTimer((BB.durationTicks - this.s.tick) * STEP);
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    for (const e of this.s.events) {
      const p = cellPos(e.cell);
      if (e.crate) {
        this.ctx.audio.play('hurt');
        this.bursts.spawn(p.x, BB.blockY + BB.half, p.z, 1.4, 0.35);
      } else {
        this.ctx.audio.play(e.value > 1 ? 'star' : 'coin');
        this.pops.push({ x: p.x, z: p.z, t: 0 });
      }
    }
    if (this.s.events.length) this.scores();
    this.s.events.length = 0;
    grabSounds(this.s.grab, this.ctx.audio);
    const counts: Record<BlockKind, number> = { q: 0, ex: 0, crate: 0 };
    this.s.blocks.forEach((blk, c) => {
      const p = cellPos(c);
      // bumped blocks hop up then vanish; active blocks bob gently
      if (blk.active || blk.bump > 0) {
        const hop = blk.bump > 0 ? Math.sin((1 - blk.bump / 14) * Math.PI) * 0.5 : Math.sin(this.t * 2 + c) * 0.05;
        const scale = blk.active ? 1 : blk.bump / 14;
        InstancedProp.compose(this.m, p.x, BB.blockY + BB.half + hop, p.z, 0, scale);
        this.props[blk.kind].setMatrixAt(counts[blk.kind]++, this.m);
      }
    });
    for (const k of Object.keys(counts) as BlockKind[]) {
      this.props[k].setCount(counts[k]);
      this.props[k].commit();
    }
    // coin pops
    let n = 0;
    this.pops = this.pops.filter((p) => (p.t += dt) < 0.6);
    for (const p of this.pops) {
      InstancedProp.compose(this.m, p.x, BB.blockY + BB.half * 2 + p.t * 3, p.z, p.t * 12, 1);
      this.coins.setMatrixAt(n++, this.m);
    }
    this.coins.setCount(n);
    this.coins.commit();
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.render(b, dt, this.started ? alpha : 1, null, isHeld(this.s.grab, i)));
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return blockBopResult(this.s);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    Object.values(this.props).forEach((p) => p.dispose());
    this.coins.dispose();
    this.floor.dispose();
    this.bursts.dispose();
    this.root.removeFromParent();
  }
}

export const blockBop: MinigameDef = {
  id: 'block-bop',
  title: 'Bloco Bate-Bate',
  formats: ['ffa'],
  instructions: 'Pule embaixo dos blocos para bater neles. "?" vale 1, "!" vale 3. As caixas são falsas!',
  controls: { move: 'correr', a: 'pular', c: 'agarrar' },
  durationSec: 30,
  assets: [...ARENA_TILES_TALL, 'Cube_Question', 'Cube_Exclamation', 'Cube_Crate', 'Coin'],
  create: (ctx) => new BlockBop(ctx),
  cpuPolicy: (view, slot, d, rng) => blockBopCpu(view as BlockBopState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(blockBop);
