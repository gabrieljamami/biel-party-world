import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createCannon, stepCannon, cannonResult, ballPos, blastRadius, CC, type CannonState } from './logic';
import { cannonCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL } from '../kit/Arena';
import { skillSimulate } from '../../sim/headless';
import { InstancedProp } from '../../assets/InstancedProp';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import { Bursts, Markers } from '../kit/Fx';
import { STEP } from '../../core/Loop';

class CannonCrossfire {
  readonly s: CannonState;
  private root = new THREE.Group();
  private floors: ReturnType<typeof buildFloor>[] = [];
  private cannons: AssetInstance[] = [];
  private balls: InstancedProp;
  private markers: Markers;
  private bursts: Bursts;
  private puffs: Bursts;
  private reticles: THREE.Mesh[] = [];
  private own: { geo: THREE.BufferGeometry[]; mat: THREE.Material[] } = { geo: [], mat: [] };
  private views: BodyView[];
  private started = false;
  private m = new THREE.Matrix4();
  private t = 0;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    const gunners = ctx.teams[0].length ? ctx.teams[0] : [players[0]!.slot];
    this.s = createCannon(
      players.map((p) => p.slot),
      gunners,
    );
    const f = this.s.field;
    const arena = buildFloor(assets, Math.round(f.halfX + 0.4), Math.round(f.halfZ + 0.4), 2);
    // tall tiles need at least 2 rows (no 1-wide strips)
    const deck = buildFloor(assets, f.halfX > CC.halfX ? 6 : 5, 2, 2);
    deck.group.position.z = f.cannonZ;
    this.root.add(arena.group, deck.group);
    this.floors.push(arena, deck);
    for (const x of f.cannonX) {
      const c = assets.instance('Cannon', { scale: 0.62 });
      c.position.set(x, 0, f.cannonZ);
      this.root.add(c);
      this.cannons.push(c);
    }
    this.balls = new InstancedProp(assets, 'Cannonball', 12, { scale: 0.5, pivot: 'center' });
    this.root.add(this.balls.group);
    this.markers = new Markers(this.root, 12);
    this.bursts = new Bursts(this.root);
    this.puffs = new Bursts(this.root, '#ffffff');
    const rGeo = new THREE.TorusGeometry(blastRadius(this.s) * 0.8, 0.09, 8, 32).rotateX(-Math.PI / 2);
    const rMat = new THREE.MeshBasicMaterial({ color: '#ff3b30' });
    this.own.geo.push(rGeo);
    this.own.mat.push(rMat);
    for (let g = 0; g < this.s.gunners.length; g++) {
      const r = new THREE.Mesh(rGeo, rMat);
      r.position.y = 0.08;
      this.root.add(r);
      this.reticles.push(r);
    }
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    const back = f.cannonZ - 0.6;
    frameArena(camera, f.halfX + 1, (f.halfZ - back) / 2 + 0.9, 56, new THREE.Vector3(0, 0, (f.halfZ + back) / 2));
    ctx.setTimer(CC.durationTicks / 60);
    this.scores();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.gunners.includes(slot) ? 'canhão' : this.s.outAt[i]! < 0 ? 'vivo' : 'fora'));
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepCannon(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    this.ctx.setTimer((CC.durationTicks - this.s.tick) * STEP);
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    for (const e of this.s.events) {
      if (e.kind === 'fire') {
        this.ctx.audio.play('boom', { volume: 0.5 });
        const c = this.cannons[e.cannon]!;
        c.scale.setScalar(0.85);
        const si = this.s.slots.indexOf(e.gunner);
        void this.ctx.players[si]!.view.play('punch', { once: true });
      } else {
        this.ctx.audio.play('boom');
        this.ctx.shake(0.45);
        this.bursts.spawn(e.x, 0.5, e.z, blastRadius(this.s) * 1.6, 0.4);
        if (e.hit.length) this.scores();
      }
    }
    this.s.events.length = 0;
    this.cannons.forEach((c, k) => {
      c.rotation.y = this.s.aim[k]! - Math.PI / 2;
      c.scale.setScalar(Math.min(1, c.scale.x + dt * 1.2));
    });
    this.reticles.forEach((m, g) => {
      const r = this.s.reticles[g]!;
      m.position.x = r.x;
      m.position.z = r.z;
      m.scale.setScalar(1 + Math.sin(this.t * 8 + g) * 0.06);
    });
    let n = 0;
    this.markers.begin();
    for (const b of this.s.balls) {
      const k = Math.min(1, (b.t + alpha) / CC.flight);
      const p = ballPos(b, k);
      InstancedProp.compose(this.m, p.x, p.y, p.z, 0, 1);
      this.balls.setMatrixAt(n++, this.m);
      this.markers.add(b.tx, 0, b.tz, blastRadius(this.s) * (0.8 + k * 1.2));
    }
    this.markers.end();
    this.balls.setCount(n);
    this.balls.commit();
    this.bursts.update(dt);
    this.puffs.update(dt);
    this.s.bodies.forEach((b, i) => {
      const outAt = this.s.outAt[i]!;
      this.views[i]!.render(b, dt, this.started ? alpha : 1, outAt >= 0 ? 'dazed' : null);
      // knocked-out runners faint, then vanish in a puff after 3 s
      if (outAt >= 0 && this.views[i]!.vanish((this.s.tick - outAt) * STEP)) {
        this.puffs.spawn(b.x, 0.8, b.z, 1.4, 0.4);
        this.ctx.audio.play('whoosh', { volume: 0.5 });
      }
    });
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return cannonResult(this.s, this.ctx.teams);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.cannons.forEach((c) => AssetRegistry.disposeInstance(c));
    this.floors.forEach((f) => f.dispose());
    this.balls.dispose();
    this.markers.dispose();
    this.bursts.dispose();
    this.puffs.dispose();
    this.own.geo.forEach((g) => g.dispose());
    this.own.mat.forEach((m) => m.dispose());
    this.root.removeFromParent();
  }
}

export const cannonCrossfire: MinigameDef = {
  id: 'cannon-crossfire',
  title: 'Fogo Cruzado',
  formats: ['1v3'],
  instructions: 'Artilheiros: mirem os canhões e acertem os corredores. Corredores: desviem! Os corredores vencem se alguém sobreviver 30 segundos.',
  controls: { move: 'artilheiro: mirar · corredor: correr', a: 'artilheiro: atirar · corredor: pular' },
  durationSec: 30,
  assets: [...ARENA_TILES_TALL, 'Cannon', 'Cannonball'],
  create: (ctx) => new CannonCrossfire(ctx),
  cpuPolicy: (view, slot, d, rng) => cannonCpu(view as CannonState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(cannonCrossfire);
