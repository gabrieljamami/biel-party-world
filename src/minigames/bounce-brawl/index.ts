import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createBrawl, stepBrawl, brawlResult, BB2, type BrawlState } from './logic';
import { brawlCpu } from './cpu';
import { frameArena, BodyView, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import { AnimatedView } from '../../players/AnimatedView';
import { Bursts } from '../kit/Fx';

/** The rock tapers: its domed top has radius ≈1.55 and sits at y 2.75–2.91 (measured), so scale it to the logic radius. */
const MESA = { id: 'RockPlatforms_Medium' as const, topRadius: 1.55, top: 2.84 };

class BounceBrawl {
  readonly s: BrawlState;
  private root = new THREE.Group();
  private mesa: AssetInstance;
  private pads: AnimatedView[] = [];
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createBrawl(
      players.map((p) => p.slot),
      ctx.format === '2v2' || ctx.format === '1v3' ? ctx.teams : null,
    );
    const scale = this.s.radius / MESA.topRadius;
    this.mesa = assets.instance(MESA.id, { scale });
    // bigger arenas (5–8 players) only grow wider: keep the 4-player height so it doesn't become a pillar
    const yScale = Math.min(scale, BB2.radius / MESA.topRadius);
    this.mesa.scale.y = yScale / scale;
    this.mesa.position.y = -MESA.top * yScale;
    this.root.add(this.mesa);
    for (const p of BB2.bouncers) {
      const v = new AnimatedView(assets, 'Bouncer', { scale: 0.65 });
      void v.playClip('Bouncer_Idle');
      v.root.position.set(p.x, 0, p.z);
      this.root.add(v.root);
      this.pads.push(v);
    }
    this.bursts = new Bursts(this.root, '#ffffff');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, this.s.radius, this.s.radius, 58, new THREE.Vector3(0, 0, 0.6));
    ctx.setTimer(BB2.maxTicks / 60);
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
    stepBrawl(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    this.ctx.setTimer((BB2.maxTicks - this.s.tick) / 60);
  }

  render(dt: number, alpha: number): void {
    const a = this.ctx.audio;
    for (const e of this.s.events) {
      const i = this.s.slots.indexOf(e.slot);
      if (e.kind === 'punch') {
        a.play('whoosh', { volume: 0.5 });
        void this.ctx.players[i]!.view.play('punch', { once: true, fade: 0.05 });
      } else if (e.kind === 'hit') {
        a.play('hurt');
        this.ctx.shake(0.25);
        const b = this.s.bodies[i]!;
        this.bursts.spawn(b.x, b.y + 1, b.z, 0.9, 0.25);
      } else if (e.kind === 'bounce') {
        a.play('bounce');
        void this.pads[e.pad]!.playClip('Bouncer_Bounce', { once: true }).then(() => this.pads[e.pad]?.playClip('Bouncer_Idle'));
      } else {
        a.play('boom', { volume: 0.4 });
        this.scores();
      }
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, a);
    for (const p of this.pads) p.update(dt);
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => {
      const punching = this.s.punchT[i]! >= 0;
      this.views[i]!.render(b, dt, this.started ? alpha : 1, punching ? 'punch' : null, isHeld(this.s.grab, i));
    });
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return brawlResult(this.s, this.ctx.format === '2v2' || this.ctx.format === '1v3' ? this.ctx.teams : null);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    AssetRegistry.disposeInstance(this.mesa);
    this.pads.forEach((p) => p.dispose());
    this.bursts.dispose();
    this.root.removeFromParent();
  }
}

export const bounceBrawl: MinigameDef = {
  id: 'bounce-brawl',
  title: 'Briga Saltitante',
  formats: ['duel', 'ffa', '2v2', '1v3'],
  instructions: 'Soque os rivais para fora da mesa! Cada golpe que você leva te joga mais longe. Os trampolins te lançam para o alto. Em times, o time com mais gente de pé vence.',
  controls: { move: 'correr', a: 'socar', b: 'pular', c: 'agarrar / arremessar' },
  durationSec: 45,
  assets: ['RockPlatforms_Medium', 'Bouncer'],
  create: (ctx) => new BounceBrawl(ctx),
  cpuPolicy: (view, slot, d, rng) => brawlCpu(view as BrawlState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(bounceBrawl);
