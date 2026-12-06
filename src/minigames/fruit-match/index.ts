import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createFruit, stepFruit, fruitResult, tileCenter, fmHalf, isSafe, FM, type FruitState } from './logic';
import { fruitCpu } from './cpu';
import { FruitKit } from './fruits';
import { frameArena, BodyView, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { Bursts } from '../kit/Fx';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';

const THICK = 0.4;

interface TileView {
  group: THREE.Group;
  plate: THREE.Mesh;
  fruit: THREE.Group | null;
  kind: number;
}

/** a big screen beside the arena that shows the fruit to find (or a "?" while memorising) */
interface Screen {
  root: THREE.Group;
  fruits: THREE.Group[];
  question: AssetInstance;
}

class FruitMatch {
  readonly s: FruitState;
  private root = new THREE.Group();
  private kit = new FruitKit();
  private tiles: TileView[] = [];
  private screens: Screen[] = [];
  private plateGeo = new THREE.BoxGeometry(FM.tile, THICK, FM.tile);
  private sideMat = new THREE.MeshStandardMaterial({ color: '#c9a77a', roughness: 0.8 });
  private topMat = new THREE.MeshStandardMaterial({ color: '#fff3d6', roughness: 0.7 });
  private safeMat = new THREE.MeshStandardMaterial({ color: '#9df08f', roughness: 0.7, emissive: '#2fbf3a', emissiveIntensity: 0.35 });
  private backMat = new THREE.MeshStandardMaterial({ color: '#7b5cff', roughness: 0.7 });
  private own: { geo: THREE.BufferGeometry[]; mat: THREE.Material[] } = { geo: [], mat: [] };
  private views: BodyView[];
  private bursts: Bursts;
  private started = false;
  private t = 0;
  private round = -1;

  constructor(private ctx: MinigameContext) {
    const { scene, camera, players, assets } = ctx;
    scene.add(this.root);
    this.s = createFruit(
      players.map((p) => p.slot),
      ctx.rng,
    );
    const half = fmHalf(this.s);
    // tiles: cream top with the fruit, purple underside (shown when flipped)
    const mats = [this.sideMat, this.sideMat, this.topMat, this.backMat, this.sideMat, this.sideMat];
    for (let i = 0; i < this.s.n * this.s.n; i++) {
      const group = new THREE.Group();
      const c = tileCenter(this.s, i);
      group.position.set(c.x, -THICK / 2, c.z);
      const plate = new THREE.Mesh(this.plateGeo, mats.slice());
      plate.castShadow = plate.receiveShadow = true;
      group.add(plate);
      this.root.add(group);
      this.tiles.push({ group, plate, fruit: null, kind: -1 });
    }
    // slime far below
    const slimeGeo = new THREE.PlaneGeometry(90, 90).rotateX(-Math.PI / 2);
    const slimeMat = new THREE.MeshStandardMaterial({ color: '#ff74c8', emissive: '#c2187a', emissiveIntensity: 0.35, roughness: 0.15, transparent: true, opacity: 0.95 });
    this.own.geo.push(slimeGeo);
    this.own.mat.push(slimeMat);
    const slime = new THREE.Mesh(slimeGeo, slimeMat);
    slime.position.y = FM.outY - 1.5;
    slime.receiveShadow = true;
    this.root.add(slime);
    // screens: behind the arena and on both back corners, tilted towards the camera
    const frameGeo = new THREE.BoxGeometry(5.2, 3.6, 0.4);
    const panelGeo = new THREE.PlaneGeometry(4.6, 3.0);
    const postGeo = new THREE.CylinderGeometry(0.18, 0.22, 1, 8);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#2b2d42', roughness: 0.6 });
    const panelMat = new THREE.MeshStandardMaterial({ color: '#1c2250', emissive: '#27306e', emissiveIntensity: 0.6, roughness: 0.4 });
    this.own.geo.push(frameGeo, panelGeo, postGeo);
    this.own.mat.push(frameMat, panelMat);
    const spots: [number, number, number, number][] = [
      [0, 5.2, -half - 3.2, 0],
      [-half - 3.4, 4.2, -half + 1, 0.75],
      [half + 3.4, 4.2, -half + 1, -0.75],
    ];
    for (const [x, y, z, ry] of spots) {
      const root = new THREE.Group();
      root.position.set(x, y, z);
      root.rotation.set(-0.35, ry, 0);
      const frame = new THREE.Mesh(frameGeo, frameMat);
      frame.castShadow = true;
      root.add(frame);
      const panel = new THREE.Mesh(panelGeo, panelMat);
      panel.position.z = 0.21;
      root.add(panel);
      const post = new THREE.Mesh(postGeo, frameMat);
      post.scale.y = y + 8;
      post.position.set(0, -(y + 8) / 2 - 1.6, -0.1);
      root.add(post);
      const fruits = FRUIT_KINDS.map((k) => {
        const f = this.kit.make(k, false);
        f.scale.setScalar(1.6);
        f.position.set(0, -1.05, 0.9);
        f.visible = false;
        root.add(f);
        return f;
      });
      const question = assets.instance('Cube_Question', { scale: 0.62, pivot: 'raw', castShadow: false });
      question.position.set(0, 0, 0.9);
      root.add(question);
      this.root.add(root);
      this.screens.push({ root, fruits, question });
    }
    this.bursts = new Bursts(this.root, '#ff9ad6');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    frameArena(camera, half + 0.6, half + 2.4, 55, new THREE.Vector3(0, 0.8, -1.6));
    ctx.setTimer(-1);
    this.scores();
    this.syncFruits();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.outAt[i]! < 0 ? 'vivo' : 'fora'));
    this.ctx.setScores(out);
  }

  /** new round: put this round's fruit on every tile */
  private syncFruits(): void {
    if (this.round === this.s.round) return;
    this.round = this.s.round;
    this.tiles.forEach((tv, i) => {
      const kind = this.s.layout[i]!;
      if (tv.kind === kind && tv.fruit) return;
      tv.fruit?.removeFromParent();
      tv.fruit = this.kit.make(kind);
      tv.fruit.position.y = THICK / 2;
      tv.fruit.rotation.y = ((i * 37) % 360) * (Math.PI / 180) * 0.25 - 0.4;
      tv.kind = kind;
      tv.group.add(tv.fruit);
    });
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepFruit(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    const p = this.s.phase;
    this.ctx.setTimer(p === 'show' || p === 'pick' ? this.s.timer / 60 : -1);
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    const a = this.ctx.audio;
    for (const e of this.s.events) {
      if (e.kind === 'out') {
        a.play('hurt');
        const b = this.s.bodies[this.s.slots.indexOf(e.slot)]!;
        this.bursts.spawn(b.x, FM.outY - 1.4, b.z, 2.2, 0.5);
        this.scores();
      } else if (e.phase === 'hide' || e.phase === 'reveal') a.play('whoosh', { volume: 0.6 });
      else if (e.phase === 'pick') a.play('go');
      else if (e.phase === 'drop') {
        a.play('boom', { volume: 0.6 });
        this.ctx.shake(0.25);
      } else if (e.phase === 'show') a.play('star', { volume: 0.5 });
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, a);
    this.syncFruits();
    this.drawTiles();
    this.drawScreens();
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => {
      const out = this.s.outAt[i]! >= 0;
      this.views[i]!.render(b, dt, this.started ? alpha : 1, out ? 'jumpAir' : null, isHeld(this.s.grab, i));
      if (out && b.y < FM.outY - 1.2) this.ctx.players[i]!.view.root.visible = false;
    });
  }

  private drawTiles(): void {
    const s = this.s;
    const k = 1 - s.timer / phaseLength(s);
    const ease = (x: number) => x * x * (3 - 2 * x);
    let flip = 0; // 0 face up, 1 face down
    if (s.phase === 'hide') flip = ease(Math.min(1, k));
    else if (s.phase === 'pick') flip = 1;
    else if (s.phase === 'reveal') flip = 1 - ease(Math.min(1, k * 1.4));
    this.tiles.forEach((tv, i) => {
      const safe = isSafe(s, i);
      const c = tileCenter(s, i);
      let y = -THICK / 2;
      let tilt = 0;
      if (s.phase === 'drop' && !safe) {
        const sec = (FM.dropTicks - s.timer) / 60;
        y -= sec * sec * 9;
        tilt = sec * 0.6 * ((i % 2) * 2 - 1);
      } else if (s.phase === 'restore' && !safe) {
        y -= (1 - ease(k)) * 14;
      } else if (s.phase === 'reveal' && !safe && k > 0.8) {
        // a little shake just before the wrong tiles go
        y += Math.sin(this.t * 60 + i) * 0.04;
      }
      tv.group.position.set(c.x, y, c.z);
      tv.group.rotation.set(flip * Math.PI, 0, tilt);
      tv.group.visible = y > -16;
      const mats = tv.plate.material as THREE.Material[];
      mats[2] = (s.phase === 'drop' || s.phase === 'restore') && safe ? this.safeMat : this.topMat;
      if (tv.fruit) {
        // the fruit is on the top face: hidden while the tile is face down
        tv.fruit.visible = flip < 0.5;
        tv.fruit.position.y = THICK / 2 + (flip === 0 ? Math.abs(Math.sin(this.t * 2.2 + i)) * 0.06 : 0);
      }
    });
  }

  private drawScreens(): void {
    const s = this.s;
    const showFruit = s.phase === 'pick' || s.phase === 'reveal' || s.phase === 'drop';
    for (const sc of this.screens) {
      sc.fruits.forEach((f, kind) => {
        f.visible = showFruit && kind === s.target;
        if (f.visible) {
          f.rotation.y = Math.sin(this.t * 2) * 0.5;
          const pop = s.phase === 'pick' ? Math.min(1, (FM.pickTicks[s.round]! - s.timer) / 12) : 1;
          f.scale.setScalar(1.6 * pop);
        }
      });
      sc.question.visible = !showFruit;
      sc.question.rotation.y = this.t * 1.2;
    }
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return fruitResult(this.s);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.screens.forEach((sc) => AssetRegistry.disposeInstance(sc.question));
    this.kit.dispose();
    this.plateGeo.dispose();
    [this.sideMat, this.topMat, this.safeMat, this.backMat].forEach((m) => m.dispose());
    this.own.geo.forEach((g) => g.dispose());
    this.own.mat.forEach((m) => m.dispose());
    this.bursts.dispose();
    this.root.removeFromParent();
  }
}

const FRUIT_KINDS = [0, 1, 2, 3, 4, 5, 6, 7];

function phaseLength(s: FruitState): number {
  switch (s.phase) {
    case 'show':
      return FM.showTicks[s.round]!;
    case 'hide':
      return FM.hideTicks;
    case 'pick':
      return FM.pickTicks[s.round]!;
    case 'reveal':
      return FM.revealTicks;
    case 'drop':
      return FM.dropTicks;
    case 'restore':
      return FM.restoreTicks;
  }
}

export const fruitMatch: MinigameDef = {
  id: 'fruit-match',
  title: 'Memória de Frutas',
  formats: ['ffa'],
  instructions:
    'Cada quadrado mostra uma fruta: memorize onde cada uma está! Depois os quadrados viram e uma fruta aparece nos telões. Corra até um quadrado que tinha essa fruta antes do tempo acabar: todos os outros caem na gosma. São 3 rodadas, cada vez com menos tempo e menos quadrados certos. Quem sobrar vence!',
  controls: { move: 'correr', a: 'pular', c: 'agarrar' },
  durationSec: 60,
  assets: ['Cube_Question'],
  create: (ctx) => new FruitMatch(ctx),
  cpuPolicy: (view, slot, d, rng) => fruitCpu(view as FruitState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(fruitMatch);
