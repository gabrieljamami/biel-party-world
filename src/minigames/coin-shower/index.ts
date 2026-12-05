import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createCoinShower, stepCoinShower, coinShowerResult, CS, type CoinShowerState } from './logic';
import { coinShowerCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { InstancedProp } from '../../assets/InstancedProp';
import { Bursts, Markers } from '../kit/Fx';
import { skillSimulate } from '../../sim/headless';
import { STEP } from '../../core/Loop';

class CoinShower {
  readonly s: CoinShowerState;
  private floor: ReturnType<typeof buildFloor>;
  private coins: InstancedProp;
  private gold: InstancedProp;
  private bombs: InstancedProp;
  private markers: Markers;
  private bursts: Bursts;
  private views: BodyView[];
  private root = new THREE.Group();
  private m = new THREE.Matrix4();
  private t = 0;
  private started = false;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    this.s = createCoinShower(players.map((p) => p.slot));
    scene.add(this.root);
    const tiles = this.s.half > CS.half ? 9 : 7;
    this.floor = buildFloor(assets, tiles, tiles, 2);
    this.root.add(this.floor.group);
    this.coins = new InstancedProp(assets, 'Coin', 80, { scale: 0.36, pivot: 'center' });
    this.gold = new InstancedProp(assets, 'Coin', 12, { scale: 0.6, pivot: 'center' });
    this.bombs = new InstancedProp(assets, 'Bomb', 40, { scale: 0.55, pivot: 'center' });
    this.root.add(this.coins.group, this.gold.group, this.bombs.group);
    this.markers = new Markers(this.root, 120);
    this.bursts = new Bursts(this.root);
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, this.s.half, this.s.half, 58);
    ctx.setTimer(CS.durationTicks / 60);
    ctx.setScores(this.scoresUi());
  }

  private scoresUi(): (string | number)[] {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.scores[i]!));
    return out;
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    const inputs = this.ctx.players.map((p) => p.input());
    stepCoinShower(this.s, inputs, this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    this.ctx.setTimer((CS.durationTicks - this.s.tick) * STEP);
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    const a = this.ctx.audio;
    for (const e of this.s.events) {
      if (e.kind === 'pickup') a.play('coin', { pitch: e.value > 1 ? 1.3 : 1 });
      else {
        a.play('boom');
        this.bursts.spawn(e.x, 0.6, e.z, 2.4);
        this.ctx.shake(0.4);
      }
    }
    if (this.s.events.length) this.ctx.setScores(this.scoresUi());
    this.s.events.length = 0;
    grabSounds(this.s.grab, a);
    let nc = 0;
    let ng = 0;
    let nb = 0;
    this.markers.begin();
    for (const it of this.s.items) {
      const y = it.y > 0 ? Math.max(0, it.y - CS.fallSpeed * STEP * alpha) : 0;
      if (it.kind === 'bomb') {
        InstancedProp.compose(this.m, it.x, y + 0.3, it.z, this.t * 2, 1);
        this.bombs.setMatrixAt(nb++, this.m);
      } else {
        const prop = it.kind === 'gold' ? this.gold : this.coins;
        InstancedProp.compose(this.m, it.x, y + 0.5, it.z, this.t * 4 + it.id, 1);
        prop.setMatrixAt(it.kind === 'gold' ? ng++ : nc++, this.m);
      }
      if (y > 0) this.markers.add(it.x, 0, it.z, it.kind === 'bomb' ? CS.blastR * 1.6 : 0.8 + (1 - y / CS.dropY) * 0.6);
    }
    this.markers.end();
    this.coins.setCount(nc);
    this.gold.setCount(ng);
    this.bombs.setCount(nb);
    this.coins.commit();
    this.gold.commit();
    this.bombs.commit();
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.render(b, dt, this.started ? alpha : 1, null, isHeld(this.s.grab, i)));
  }

  isFinished(): boolean {
    return this.s.finished;
  }

  getResult() {
    return coinShowerResult(this.s);
  }

  cpuView() {
    return this.s;
  }

  dispose(): void {
    this.floor.dispose();
    this.coins.dispose();
    this.gold.dispose();
    this.bombs.dispose();
    this.markers.dispose();
    this.bursts.dispose();
    this.root.removeFromParent();
  }
}

export const coinShower: MinigameDef = {
  id: 'coin-shower',
  title: 'Chuva de Moedas',
  formats: ['ffa'],
  instructions: 'Pegue o máximo de moedas em 30 segundos. As moedas douradas valem 3. Desvie das bombas!',
  controls: { move: 'correr', a: 'pular', c: 'agarrar' },
  durationSec: 30,
  assets: [...ARENA_TILES_TALL, 'Coin', 'Bomb'],
  create: (ctx) => new CoinShower(ctx),
  cpuPolicy: (view, slot, d, rng) => coinShowerCpu(view as CoinShowerState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(coinShower);
