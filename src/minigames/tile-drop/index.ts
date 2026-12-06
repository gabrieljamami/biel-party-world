import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createTileDrop, stepTileDrop, tileDropResult, tileCenter, tdHalf, floorY, floorOfY, outY, TD, type TileDropState } from './logic';
import { tileDropCpu } from './cpu';
import { frameArena, BodyView, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Bursts } from '../kit/Fx';
import { skillSimulate } from '../../sim/headless';

const teamFormat = (ctx: MinigameContext) => (ctx.format === '2v2' || ctx.format === '1v3' ? ctx.teams : null);

/** each floor has its own strong colour so you can tell at a glance which one you're on (no reds: red = falling) */
const FLOOR_TINT = ['#ffd23f', '#7ed957', '#35d0e0', '#4f7cff', '#b065ff'].map((c) => new THREE.Color(c));
const HOT = new THREE.Color('#ff3b2f');
/** camera pitch: low enough to read the floor you're on and see part of the floors below */
const PITCH = 30;
const TILE_THICK = 0.8;

class TileDrop {
  readonly s: TileDropState;
  private root = new THREE.Group();
  private floors: THREE.InstancedMesh[] = [];
  private tileGeo = new RoundedBoxGeometry(TD.tile, TILE_THICK, TD.tile, 2, 0.14);
  private tileMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 });
  private bursts: Bursts;
  private views: BodyView[];
  private started = false;
  private t = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private sc = new THREE.Vector3(1, 1, 1);
  private col = new THREE.Color();
  /** floor the camera shows, and its smoothed height */
  private focus = 0;
  private camY = 0;
  private camOffset = new THREE.Vector3();

  constructor(private ctx: MinigameContext) {
    const { scene, assets, camera, players } = ctx;
    scene.add(this.root);
    this.s = createTileDrop(
      players.map((p) => p.slot),
      teamFormat(ctx),
    );
    void assets;
    for (let k = 0; k < TD.floors; k++) {
      // one instance per tile so each can shake and fall on its own; the instance colour is the floor colour
      const mesh = new THREE.InstancedMesh(this.tileGeo, this.tileMat, this.s.n * this.s.n);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.setColorAt(0, this.col.set('#ffffff'));
      this.root.add(mesh);
      this.floors.push(mesh);
    }
    this.bursts = new Bursts(this.root, '#c98b4a');
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    const h = tdHalf(this.s);
    frameArena(camera, h, h + 0.6, PITCH, new THREE.Vector3(0, 0, 0.6));
    this.camOffset.copy(camera.position);
    ctx.setTimer(-1);
    this.scores();
    this.drawTiles();
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => (out[slot] = this.s.outAt[i]! < 0 ? `andar ${this.s.onFloor[i]! + 1}` : 'caiu'));
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepTileDrop(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
  }

  /** The camera shows the highest floor with a living human on it; once they're all out, the highest floor with anyone on it. */
  private pickFocus(): number {
    const alive = (i: number) => this.s.outAt[i]! < 0;
    const floorOf = (i: number) => Math.min(TD.floors - 1, floorOfY(this.s.bodies[i]!.y));
    const humans = this.ctx.players.map((p, i) => (!p.cpu && alive(i) ? floorOf(i) : Infinity));
    let f = Math.min(...humans);
    if (f === Infinity) f = Math.min(...this.s.bodies.map((_, i) => (alive(i) ? floorOf(i) : Infinity)));
    return f === Infinity ? this.focus : f;
  }

  private drawTiles(): void {
    this.s.floors.forEach((tiles, k) => {
      const prop = this.floors[k]!;
      // floors above the one on screen would block the view
      prop.visible = k >= this.focus;
      let n = 0;
      tiles.forEach((tile, i) => {
        const c = tileCenter(this.s, k, i);
        let x = c.x;
        let y = floorY(k) - TILE_THICK / 2;
        let z = c.z;
        let rx = 0;
        let rz = 0;
        this.col.copy(FLOOR_TINT[k % FLOOR_TINT.length]!);
        if (tile.state === 1) {
          // shake harder and glow redder as the fuse burns down
          const f = 1 - tile.t / TD.fuseTicks;
          const a = 0.02 + f * 0.09;
          x += Math.sin(this.t * 47 + i) * a;
          z += Math.cos(this.t * 39 + i * 3) * a;
          y -= f * 0.12;
          rx = Math.sin(this.t * 31 + i) * a * 0.4;
          this.col.lerp(HOT, 0.25 + f * 0.6);
        } else if (tile.state === 2) {
          const sec = tile.t / 60;
          if (sec > 1.2) return;
          y -= sec * sec * 14;
          rx = sec * 0.8;
          rz = sec * 0.5;
          this.col.lerp(HOT, 0.85);
        }
        this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(rx, 0, rz)), this.sc);
        prop.setMatrixAt(n, this.m);
        prop.setColorAt(n, this.col);
        n++;
      });
      prop.count = n;
      prop.instanceMatrix.needsUpdate = true;
      if (prop.instanceColor) prop.instanceColor.needsUpdate = true;
    });
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    const a = this.ctx.audio;
    for (const e of this.s.events) {
      if (e.kind === 'touch') a.play('tick', { volume: 0.35 });
      else if (e.kind === 'drop') {
        if (e.floor >= this.focus) a.play('whoosh', { volume: 0.4 });
        const c = tileCenter(this.s, e.floor, e.tile);
        this.bursts.spawn(c.x, floorY(e.floor), c.z, 1.6, 0.35);
      } else if (e.kind === 'land') {
        a.play('land');
        this.scores();
      } else {
        a.play('hurt');
        this.ctx.shake(0.3);
        this.scores();
      }
    }
    this.s.events.length = 0;
    grabSounds(this.s.grab, a);
    // camera: follow the chosen floor down
    this.focus = this.pickFocus();
    const targetY = floorY(this.focus);
    this.camY += (targetY - this.camY) * Math.min(1, dt * 4);
    this.ctx.camera.position.set(this.camOffset.x, this.camOffset.y + this.camY, this.camOffset.z);
    this.ctx.camera.lookAt(0, this.camY, 0.6);
    this.drawTiles();
    this.bursts.update(dt);
    this.s.bodies.forEach((b, i) => {
      const out = this.s.outAt[i]! >= 0;
      const v = this.views[i]!;
      v.render(b, dt, this.started ? alpha : 1, out ? 'jumpAir' : null, isHeld(this.s.grab, i));
      // players above the floor on screen are hidden (their markers point up); the fallen vanish below
      const root = this.ctx.players[i]!.view.root;
      if (floorOfY(b.y) < this.focus || (out && b.y < outY() - 6)) root.visible = false;
    });
  }

  /** marker on the top / bottom screen edge for players on another floor */
  markerHint(slot: number): 'above' | 'below' | null {
    const i = this.s.slots.indexOf(slot);
    if (i < 0 || this.s.outAt[i]! >= 0) return null;
    const f = Math.min(TD.floors - 1, floorOfY(this.s.bodies[i]!.y));
    return f < this.focus ? 'above' : f > this.focus ? 'below' : null;
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return tileDropResult(this.s, teamFormat(this.ctx));
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.floors.forEach((f) => f.dispose());
    this.tileGeo.dispose();
    this.tileMat.dispose();
    this.bursts.dispose();
    this.root.removeFromParent();
  }
}

export const tileDrop: MinigameDef = {
  id: 'tile-drop',
  title: 'Chão Desabando',
  formats: ['ffa', '2v2', '1v3'],
  instructions:
    'São 5 andares de blocos soltos, cada andar de uma cor: pule de bloco em bloco! Cada bloco que você toca cai 1 segundo depois. Caiu? Você pousa no andar de baixo e pode se mover no ar até um bloco. Quem cair do último andar está fora. O último de pé vence!',
  controls: { move: 'correr (e se mover no ar)', a: 'pular', c: 'agarrar / arremessar' },
  durationSec: 60,
  edgeArrows: true,
  assets: [],
  create: (ctx) => new TileDrop(ctx),
  cpuPolicy: (view, slot, d, rng) => tileDropCpu(view as TileDropState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(tileDrop);
