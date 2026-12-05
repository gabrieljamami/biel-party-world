import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createBridge, stepBridge, bridgeResult, edgeX, laneZOf, BR, type BridgeState } from './logic';
import { bridgeCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import { InstancedProp } from '../../assets/InstancedProp';
import { Bursts } from '../kit/Fx';

class BridgeBuilders {
  readonly s: BridgeState;
  private root = new THREE.Group();
  private floors: ReturnType<typeof buildFloor>[] = [];
  private planks: AssetInstance[][] = [[], []];
  private plankT: number[][] = [[], []];
  private props: AssetInstance[] = [];
  private crates: InstancedProp;
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;
  private m = new THREE.Matrix4();
  private ghost: THREE.Mesh[] = [];
  private own: { geo: THREE.BufferGeometry[]; mat: THREE.Material[] } = { geo: [], mat: [] };
  private t = 0;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createBridge(
      players.map((p) => p.slot),
      ctx.teams,
    );
    const start = buildFloor(assets, 2, 5, 2);
    start.group.position.x = -8;
    const goal = buildFloor(assets, 2, 5, 2);
    goal.group.position.x = 8;
    this.root.add(start.group, goal.group);
    this.floors.push(start, goal);
    const gGeo = new THREE.PlaneGeometry(BR.slotLen - 0.12, BR.deckHalf * 2 - 0.1).rotateX(-Math.PI / 2);
    const gMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false });
    this.own.geo.push(gGeo);
    this.own.mat.push(gMat);
    for (const t of [0, 1]) {
      const lz = laneZOf(t);
      for (let k = 0; k < BR.slots; k++) {
        const p = assets.instance('Bridge_Modular_Center', { pivot: 'raw', scale: 1 });
        p.scale.set(BR.slotLen / 3 + 0.01, 0.55, (BR.deckHalf * 2) / 2.3);
        p.position.set(BR.gapStart + (k + 0.5) * BR.slotLen, -0.12, lz);
        p.visible = false;
        this.root.add(p);
        this.planks[t]!.push(p);
        this.plankT[t]!.push(0);
      }
      const ghost = new THREE.Mesh(gGeo, gMat);
      ghost.position.y = 0.02;
      this.root.add(ghost);
      this.ghost.push(ghost);
      const flag = assets.instance('Goal_Flag', { scale: 0.9 });
      flag.position.set(8.6, 0, lz);
      this.root.add(flag);
      this.props.push(flag);
    }
    this.crates = new InstancedProp(assets, 'Cube_Crate', 16, { scale: 0.38, pivot: 'center' });
    this.root.add(this.crates.group);
    this.bursts = new Bursts(this.root, '#d9b27c');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, 10, 4.6, 55);
    ctx.setTimer(-1);
    this.scores();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = `${this.s.built[this.s.team[i]!]}/${BR.slots}`));
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepBridge(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    const a = this.ctx.audio;
    for (const e of this.s.events) {
      if (e.kind === 'pickup') a.play('blip');
      else if (e.kind === 'pass') a.play('select');
      else if (e.kind === 'place') {
        a.play('drum');
        const x = BR.gapStart + (e.index + 0.5) * BR.slotLen;
        this.bursts.spawn(x, 0.2, laneZOf(e.team), 1.1, 0.3);
        this.planks[e.team]![e.index]!.visible = true;
        this.plankT[e.team]![e.index] = 0.001;
        this.scores();
      } else if (e.kind === 'fall') a.play('hurt');
      else if (e.kind === 'drop') a.play('coinLoss', { volume: 0.6 });
      else if (e.kind === 'win') a.play('finish');
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, a);
    // planks drop into place
    for (const t of [0, 1]) {
      this.plankT[t]!.forEach((k, i) => {
        if (k <= 0 || k >= 1) return;
        const nk = Math.min(1, k + dt * 4);
        this.plankT[t]![i] = nk;
        this.planks[t]![i]!.position.y = -0.12 + (1 - nk) * 1.2;
      });
      const built = this.s.built[t]!;
      const ghost = this.ghost[t]!;
      ghost.visible = built < BR.slots;
      ghost.position.set(edgeX(built) + BR.slotLen / 2, 0.02, laneZOf(t));
      (ghost.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(this.t * 5) * 0.12;
    }
    // crate piles + carried crates
    let n = 0;
    for (const t of [0, 1]) {
      const lz = laneZOf(t);
      // pile sits behind the lane so it never hides the players picking up
      for (const [dx, dy, dz] of [
        [-0.4, 0.38, -1.25],
        [0.4, 0.38, -1.25],
        [0, 1.14, -1.25],
      ] as const) {
        InstancedProp.compose(this.m, BR.pileX + 0.3 + dx, dy, lz + dz, 0.3 * dx, 1);
        this.crates.setMatrixAt(n++, this.m);
      }
    }
    this.s.bodies.forEach((b, i) => {
      if (!this.s.carrying[i]) return;
      const r = this.ctx.players[i]!.view.root.position;
      InstancedProp.compose(this.m, r.x, r.y + 2.2, r.z, b.facing, 1);
      this.crates.setMatrixAt(n++, this.m);
    });
    this.crates.setCount(n);
    this.crates.commit();
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.render(b, dt, this.started ? alpha : 1, null, isHeld(this.s.grab, i)));
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return bridgeResult(this.s, this.ctx.teams);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    [...this.planks[0]!, ...this.planks[1]!, ...this.props].forEach((p) => AssetRegistry.disposeInstance(p));
    this.floors.forEach((f) => f.dispose());
    this.crates.dispose();
    this.bursts.dispose();
    this.own.geo.forEach((g) => g.dispose());
    this.own.mat.forEach((m) => m.dispose());
    this.root.removeFromParent();
  }
}

export const bridgeBuilders: MinigameDef = {
  id: 'bridge-builders',
  title: 'Construtores de Ponte',
  formats: ['2v2'],
  instructions: 'Pegue caixas da pilha, passe para o seu time e coloque-as como tábuas na beira da ponte. O primeiro time a atravessar vence!',
  controls: { move: 'correr', a: 'pegar / passar / colocar', c: 'agarrar rival' },
  durationSec: 45,
  assets: [...ARENA_TILES_TALL, 'Bridge_Modular_Center', 'Cube_Crate', 'Goal_Flag'],
  create: (ctx) => new BridgeBuilders(ctx),
  cpuPolicy: (view, slot, d, rng) => bridgeCpu(view as BridgeState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(bridgeBuilders);
