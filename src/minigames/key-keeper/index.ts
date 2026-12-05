import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createKey, stepKey, keyResult, isKeeper, keeperActive, KK, type KeyState } from './logic';
import { keyCpu } from './cpu';
import { buildFloor, frameArena, BodyView, ARENA_TILES_TALL, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import { InstancedProp } from '../../assets/InstancedProp';
import { MANIFEST } from '../../assets/manifest.gen';
import { Bursts } from '../kit/Fx';
import { STEP } from '../../core/Loop';

/** Grass tiles (2 units each): 16 columns so the two middle ones are the river (|x| < 2). */
const COLS = 16;
const ROWS = 10;

class KeyKeeper {
  readonly s: KeyState;
  private root = new THREE.Group();
  private floor: ReturnType<typeof buildFloor>;
  private crates: InstancedProp;
  private stones: InstancedProp;
  private fences: InstancedProp;
  private keys: AssetInstance[] = [];
  private own: { geo: THREE.BufferGeometry[]; mat: THREE.Material[] } = { geo: [], mat: [] };
  private water: THREE.Mesh;
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;
  private t = 0;

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    const keepers = ctx.teams[0].length ? ctx.teams[0] : [players[0]!.slot];
    this.s = createKey(
      players.map((p) => p.slot),
      keepers,
    );
    // two grass banks with the river channel between them
    const holes: string[] = [];
    for (let r = 0; r < ROWS; r++) holes.push(`${COLS / 2 - 1},${r}`, `${COLS / 2},${r}`);
    this.floor = buildFloor(assets, COLS, ROWS, 2, holes);
    this.root.add(this.floor.group);
    this.water = this.addRiver();
    // crates, bridges (stone base + plank deck) and the fence
    const crateList: THREE.Matrix4[] = [];
    const stoneList: THREE.Matrix4[] = [];
    const cb = MANIFEST.Cube_Crate.bounds;
    const sb = MANIFEST.Cube_Bricks.bounds;
    type Bounds = { min: readonly number[]; max: readonly number[] };
    const box = (list: THREE.Matrix4[], b: Bounds, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
      list.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
          new THREE.Quaternion(),
          new THREE.Vector3((x1 - x0) / (b.max[0]! - b.min[0]!), (y1 - y0) / (b.max[1]! - b.min[1]!), (z1 - z0) / (b.max[2]! - b.min[2]!)),
        ),
      );
    for (const o of KK.obstacles) {
      if (o.kind === 'bridge') {
        box(stoneList, sb, o.x - o.hx, o.x + o.hx, KK.riverY - 0.9, o.top - 0.3, o.z - o.hz + 0.12, o.z + o.hz - 0.12);
        const planks = 7;
        const w = (o.hx * 2) / planks;
        for (let p = 0; p < planks; p++) box(crateList, cb, o.x - o.hx + p * w + 0.02, o.x - o.hx + (p + 1) * w - 0.02, o.top - 0.32, o.top, o.z - o.hz, o.z + o.hz);
        continue;
      }
      // wide boxes are a row of crates
      const n = Math.max(1, Math.round(o.hx / 0.7));
      const w = (o.hx * 2) / n;
      for (let c = 0; c < n; c++) box(crateList, cb, o.x - o.hx + c * w, o.x - o.hx + (c + 1) * w, 0, o.top, o.z - o.hz, o.z + o.hz);
    }
    this.crates = new InstancedProp(assets, 'Cube_Crate', crateList.length, { scale: 1, pivot: 'center' });
    crateList.forEach((m, i) => this.crates.setMatrixAt(i, m));
    this.crates.setCount(crateList.length);
    this.crates.commit();
    this.stones = new InstancedProp(assets, 'Cube_Bricks', stoneList.length, { scale: 1, pivot: 'center' });
    stoneList.forEach((m, i) => this.stones.setMatrixAt(i, m));
    this.stones.setCount(stoneList.length);
    this.stones.commit();
    this.fences = this.addFence(assets);
    this.root.add(this.crates.group, this.stones.group, this.fences.group);
    for (let k = 0; k < this.s.keepers.length; k++) {
      const key = assets.instance('Key', { scale: 0.55 });
      this.root.add(key);
      this.keys.push(key);
    }
    this.bursts = new Bursts(this.root, '#ffffff');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, KK.halfX + 0.6, KK.halfZ + 0.8, 58, new THREE.Vector3(0, 0, 0.9));
    ctx.setTimer(KK.durationTicks / 60);
    this.scores();
  }

  private addRiver(): THREE.Mesh {
    const depth = ROWS * 2;
    const bedGeo = new THREE.PlaneGeometry(KK.riverHalf * 2, depth).rotateX(-Math.PI / 2);
    const bedMat = new THREE.MeshStandardMaterial({ color: '#d9c48f', roughness: 1 });
    const bed = new THREE.Mesh(bedGeo, bedMat);
    bed.position.y = KK.riverY - 0.9;
    bed.receiveShadow = true;
    const waterGeo = new THREE.PlaneGeometry(KK.riverHalf * 2, depth).rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({ color: '#3fa9f5', transparent: true, opacity: 0.72, roughness: 0.15, metalness: 0.1 });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = KK.riverY + 0.25;
    water.receiveShadow = true;
    this.own.geo.push(bedGeo, waterGeo);
    this.own.mat.push(bedMat, waterMat);
    this.root.add(bed, water);
    return water;
  }

  /** Wooden fence round the field edge (the walls the players bump into). */
  private addFence(assets: MinigameContext['assets']): InstancedProp {
    const spots: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const hx = KK.halfX + 0.15;
    const hz = KK.halfZ + 0.15;
    const along = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.round(len / 2);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-(z1 - z0), x1 - x0));
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const x = x0 + (x1 - x0) * k;
        // no fence over the river
        if (Math.abs(x) < KK.riverHalf && Math.abs(z1 - z0) < 0.01) continue;
        spots.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z0 + (z1 - z0) * k), q.clone(), one.clone().setX(len / n / 2)));
      }
    };
    along(-hx, -hz, hx, -hz);
    along(-hx, hz, hx, hz);
    along(-hx, -hz, -hx, hz);
    along(hx, -hz, hx, hz);
    const prop = new InstancedProp(assets, 'Fence_Middle', spots.length);
    spots.forEach((m, i) => prop.setMatrixAt(i, m));
    prop.setCount(spots.length);
    prop.commit();
    return prop;
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => {
      if (isKeeper(this.s, i)) out[slot] = keeperActive(this.s, i) ? 'chave' : 'pego';
      else out[slot] = this.s.taggedBy.includes(slot) ? 'pegou!' : 'caça';
    });
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepKey(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    this.ctx.setTimer((KK.durationTicks - this.s.tick) * STEP);
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    for (const e of this.s.events) {
      if (e.kind === 'tag') {
        this.ctx.audio.play('hurt');
        this.ctx.shake(0.4);
        const b = this.s.bodies[this.s.slots.indexOf(e.keeper)]!;
        this.bursts.spawn(b.x, b.y + 1, b.z, 1.6, 0.4);
        this.scores();
      } else {
        this.ctx.audio.play('bounce', { volume: 0.6 });
      }
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, this.ctx.audio);
    this.water.position.y = KK.riverY + 0.25 + Math.sin(this.t * 1.6) * 0.03;
    this.s.bodies.forEach((b, i) => {
      const tagged = isKeeper(this.s, i) && !keeperActive(this.s, i);
      this.views[i]!.render(b, dt, this.started ? alpha : 1, tagged ? 'dazed' : null, isHeld(this.s.grab, i));
    });
    // each Key floats above its keeper's head (dropped when tagged)
    this.s.keepers.forEach((slot, k) => {
      const key = this.keys[k]!;
      const i = this.s.slots.indexOf(slot);
      const holder = this.ctx.players[i]!.view.root;
      if (keeperActive(this.s, i)) {
        key.position.set(holder.position.x, holder.position.y + 2.3 + Math.sin(this.t * 4 + k) * 0.08, holder.position.z);
        key.rotation.y += dt * 2.5;
      } else {
        key.position.y = Math.max(holder.position.y + 0.3, key.position.y - dt * 6);
      }
    });
    this.bursts.update(dt);
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return keyResult(this.s, this.ctx.teams);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.keys.forEach((p) => AssetRegistry.disposeInstance(p));
    this.crates.dispose();
    this.stones.dispose();
    this.fences.dispose();
    this.floor.dispose();
    this.bursts.dispose();
    this.own.geo.forEach((g) => g.dispose());
    this.own.mat.forEach((m) => m.dispose());
    this.root.removeFromParent();
  }
}

export const keyKeeper: MinigameDef = {
  id: 'key-keeper',
  title: 'Guardião da Chave',
  formats: ['1v3'],
  instructions:
    'Guardiões: fiquem com a Chave até o tempo acabar; vocês correm mais rápido. Caçadores: peguem todos os guardiões (tocar ou agarrar)! O rio deixa todo mundo lento: use as pontes. Pule nas caixas para subir. Caçadores que se trombam ficam tontos.',
  controls: { move: 'correr', a: 'pular (subir nas caixas e pontes)', c: 'agarrar' },
  durationSec: 25,
  assets: [...ARENA_TILES_TALL, 'Key', 'Cube_Crate', 'Cube_Bricks', 'Fence_Middle'],
  create: (ctx) => new KeyKeeper(ctx),
  cpuPolicy: (view, slot, d, rng) => keyCpu(view as KeyState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(keyKeeper);
