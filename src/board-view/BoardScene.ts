/**
 * The board's three.js scene: terrain, props, discs, landmarks, characters, star marker,
 * coin piles, die block, junction arrows and clouds. Driven by the Director (TDD §12).
 */
import * as THREE from 'three';
import type { AssetRegistry, AssetInstance } from '../assets/AssetRegistry';
import type { BoardDef } from '../board/types';
import { buildBoard, type BuiltBoard } from './BoardBuilder';
import { BoardCamera } from './BoardCamera';
import { createLightRig, skyTexture, type LightRig } from '../core/stage';
import { CharacterView, NpcView } from '../players/CharacterView';
import type { ColorId } from '../config/palette';
import type { CharacterId } from '../config/characters';
import { InstancedProp } from '../assets/InstancedProp';
import { DieBlock } from '../assets/procedural/dieBlock';
import { Tweens, Ease } from '../core/tween';
import { cosmetic } from '../core/rng';

const _m = new THREE.Matrix4();

export class BoardScene {
  readonly scene = new THREE.Scene();
  readonly cam: BoardCamera;
  readonly board: BuiltBoard;
  readonly rig: LightRig;
  readonly characters: CharacterView[] = [];
  readonly tweens = new Tweens();
  readonly die = new DieBlock();
  /** spaces each character occupies (presentation copy) */
  readonly at: string[] = [];
  private clouds: { prop: InstancedProp; items: { x: number; y: number; z: number; s: number; v: number; r: number }[] }[] = [];
  private coinPiles: InstancedProp;
  /** pooled flying coins (dazed bursts, big gains); no allocation per frame */
  private flyCoins: InstancedProp;
  private fly: { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; spin: number }[] = [];
  private piles: Record<string, number> = {};
  private star: AssetInstance;
  starSpace = '';
  private arrows: AssetInstance[] = [];
  private arrowTargets: string[] = [];
  private arrowSel = -1;
  private mixers: THREE.AnimationMixer[] = [];
  private propActions = new Map<THREE.Object3D, THREE.AnimationMixer>();
  private bee: NpcView;
  private beeT = 0;
  private time = 0;
  hiddenStar = false;

  constructor(
    readonly reg: AssetRegistry,
    readonly def: BoardDef,
    looks: { color: ColorId; character?: CharacterId }[],
  ) {
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog('#e9f4ff', 70, 160);
    this.rig = createLightRig(this.scene, 18);
    this.board = buildBoard(reg, def);
    this.scene.add(this.board.root);
    this.cam = new BoardCamera(def.cameraBounds);

    // clouds below and around the islands
    const b = def.cameraBounds;
    for (const id of ['Cloud_1', 'Cloud_2', 'Cloud_3'] as const) {
      const prop = new InstancedProp(reg, id, 8, { castShadow: false, receiveShadow: false });
      const items = Array.from({ length: 8 }, () => {
        const below = cosmetic.chance(0.55);
        return {
          x: cosmetic.range(b.min[0]! - 30, b.max[0]! + 30),
          y: below ? cosmetic.range(-14, -6) : cosmetic.range(6, 12),
          z: cosmetic.range(b.min[2]! - 30, b.max[2]! + 20),
          s: cosmetic.range(1.0, 2.2),
          v: cosmetic.range(0.3, 0.9),
          r: cosmetic.range(0, Math.PI * 2),
        };
      });
      // keep high clouds out of the playfield centre
      for (const it of items) if (it.y > 0 && it.x > b.min[0]! && it.x < b.max[0]! && it.z > b.min[2]! && it.z < b.max[2]!) it.y = -8;
      prop.setCount(items.length);
      this.scene.add(prop.group);
      this.clouds.push({ prop, items });
    }

    this.coinPiles = new InstancedProp(reg, 'Coin', 64, { scale: 0.32 });
    this.scene.add(this.coinPiles.group);
    this.flyCoins = new InstancedProp(reg, 'Coin', 24, { scale: 0.3, pivot: 'center', castShadow: false });
    this.flyCoins.setCount(0);
    this.flyCoins.commit();
    this.scene.add(this.flyCoins.group);
    for (let i = 0; i < 24; i++) this.fly.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 1, life: 0, spin: 0 });

    // star marker
    this.star = reg.instance('Star', { scale: 0.55, pivot: 'raw' });
    this.scene.add(this.star);

    // junction arrows
    for (let i = 0; i < 3; i++) {
      const a = reg.instance('Arrow', { scale: 0.9, castShadow: false });
      a.visible = false;
      this.scene.add(a);
      this.arrows.push(a);
    }

    // characters
    looks.forEach(({ color, character }, slot) => {
      const v = new CharacterView(reg, color, { character: character ?? 'bunny' });
      this.scene.add(v.root);
      this.characters.push(v);
      this.at[slot] = def.startSpace;
    });

    // die block (hidden until rolling)
    this.die.mesh.visible = false;
    this.scene.add(this.die.mesh);

    // bee announcer flying over the castle
    this.bee = new NpcView(reg, 'Bee', 0.6);
    this.scene.add(this.bee.root);

    // idle props
    for (const crab of this.board.landmarks.crab.values()) this.animateProp(crab, 'Crab', 'Idle', false);
    for (const c of this.board.landmarks.crusher.values()) this.animateProp(c.enemy, 'Enemy', 'Idle', false);
    for (const bo of this.board.landmarks.bouncer.values()) this.animateProp(bo, 'Bouncer', 'Bouncer_Idle', false);
  }

  // ---------------------------------------------------------------- characters

  /** Offset for a character sharing a space with others. */
  slotOffset(spaceId: string, slot: number, out = new THREE.Vector3()): THREE.Vector3 {
    const occupants = this.at.map((s, i) => (s === spaceId ? i : -1)).filter((i) => i >= 0);
    const p = this.board.look.get(spaceId);
    out.copy(p);
    out.y -= 0.07 - 0.13;
    if (occupants.length <= 1) return out;
    const k = occupants.indexOf(slot);
    const a = (k / occupants.length) * Math.PI * 2 + Math.PI / 4;
    const r = occupants.length > 4 ? 0.95 : 0.55;
    out.x += Math.cos(a) * r;
    out.z += Math.sin(a) * r;
    return out;
  }

  /** Snap everyone to their current spaces (no animation). */
  snapAll(): void {
    this.characters.forEach((v, slot) => {
      this.slotOffset(this.at[slot]!, slot, v.root.position);
      v.setYaw(0);
    });
  }

  /** Smoothly spread characters that share a space. */
  settle(spaceId: string, except = -1): Promise<void> {
    const moves: Promise<void>[] = [];
    this.at.forEach((s, slot) => {
      if (s !== spaceId || slot === except) return;
      const v = this.characters[slot]!;
      const from = v.root.position.clone();
      const to = this.slotOffset(spaceId, slot);
      if (from.distanceToSquared(to) < 1e-4) return;
      moves.push(this.tweens.run(0.2, (k) => v.root.position.lerpVectors(from, to, k)));
    });
    return Promise.all(moves).then(() => {});
  }

  /** Parabolic hop between two world points (TDD §11.4). */
  async hop(slot: number, to: THREE.Vector3, duration = 0.4, peak = 0.9): Promise<void> {
    const v = this.characters[slot]!;
    const from = v.root.position.clone();
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    if (dx * dx + dz * dz > 1e-4) v.setYaw(Math.atan2(dx, dz));
    const top = Math.max(from.y, to.y) + peak;
    void v.play('hop', { once: true, timeScale: 0.458 / duration, fade: 0.05 });
    await this.tweens.run(
      duration,
      (k) => {
        v.root.position.x = from.x + dx * k;
        v.root.position.z = from.z + dz * k;
        // quadratic Bezier peaking at `top` halfway
        const a = from.y;
        const c = to.y;
        v.root.position.y = (1 - k) * (1 - k) * a + 2 * (1 - k) * k * (2 * top - (a + c) / 2) + k * k * c;
      },
      Ease.linear,
    );
    v.squash = 0.82;
  }

  // ---------------------------------------------------------------- star

  setStarSpace(id: string): void {
    this.starSpace = id;
    const tower = this.board.landmarks.tower;
    const look = this.board.look;
    const p = look.get(id);
    const d = look.dir(id);
    const left = new THREE.Vector3(-d.z, 0, d.x);
    // tower beside the path on the side with ground
    for (const sgn of [1, -1]) {
      const c = p.clone().addScaledVector(left, 2.4 * sgn);
      const key = `${Math.round(c.x / 2)},${Math.round(c.z / 2)}`;
      if (this.board.heights.get(key) === p.y - 0.07) {
        tower.position.set(c.x, p.y - 0.07, c.z);
        break;
      }
    }
    tower.rotation.y = 0;
  }

  starWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.board.look.get(this.starSpace)).add(new THREE.Vector3(0, 1.6, 0));
  }

  // ---------------------------------------------------------------- piles / arrows

  setPiles(piles: Record<string, number>): void {
    this.piles = { ...piles };
    let n = 0;
    for (const [space, coins] of Object.entries(this.piles)) {
      const p = this.board.look.get(space);
      const shown = Math.min(coins, 8);
      for (let i = 0; i < shown && n < this.coinPiles.capacity; i++) {
        const a = (i / shown) * Math.PI * 2;
        InstancedProp.compose(_m, p.x + Math.cos(a) * 0.45, p.y + 0.02, p.z + Math.sin(a) * 0.45, a, 1);
        this.coinPiles.setMatrixAt(n++, _m);
      }
    }
    this.coinPiles.setCount(n);
    this.coinPiles.commit();
  }

  showArrows(from: string, options: string[]): void {
    this.arrowTargets = options.slice();
    const p = this.board.look.get(from);
    this.arrows.forEach((a, i) => {
      const t = options[i];
      a.visible = !!t;
      if (!t) return;
      const q = this.board.look.get(t);
      const d = q.clone().sub(p);
      d.y = 0;
      d.normalize();
      a.position.copy(p).addScaledVector(d, 1.35);
      a.position.y = p.y + 0.25;
      // Arrow model points along −X
      a.rotation.y = Math.atan2(d.z, -d.x);
    });
  }

  highlightArrow(i: number): void {
    this.arrowSel = i;
  }

  hideArrows(): void {
    this.arrows.forEach((a) => (a.visible = false));
    this.arrowTargets = [];
    this.arrowSel = -1;
  }

  arrowWorld(i: number): THREE.Vector3 | null {
    const a = this.arrows[i];
    return a?.visible ? a.position : null;
  }

  // ---------------------------------------------------------------- props

  animateProp(inst: THREE.Object3D, assetId: Parameters<AssetRegistry['clip']>[0], clip: string, once: boolean): Promise<void> {
    let mixer = this.propActions.get(inst);
    if (!mixer) {
      mixer = new THREE.AnimationMixer(inst);
      this.propActions.set(inst, mixer);
      this.mixers.push(mixer);
    }
    mixer.stopAllAction();
    const action = mixer.clipAction(this.reg.clip(assetId, clip));
    action.reset();
    if (once) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else action.setLoop(THREE.LoopRepeat, Infinity);
    action.play();
    if (!once) return Promise.resolve();
    const m = mixer;
    return new Promise((resolve) => {
      const fn = (e: { action: THREE.AnimationAction }) => {
        if (e.action !== action) return;
        m.removeEventListener('finished', fn as never);
        resolve();
      };
      m.addEventListener('finished', fn as never);
    });
  }

  flashDisc(space: string): Promise<void> {
    const d = this.board.discs.get(space);
    if (!d) return Promise.resolve();
    const m = new THREE.Matrix4();
    d.mesh.getMatrixAt(d.index, m);
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    m.decompose(pos, q, s);
    return this.tweens.run(
      0.45,
      (k) => {
        const sc = 1 + Math.sin(k * Math.PI) * 0.25;
        s.set(sc, 1 + Math.sin(k * Math.PI) * 1.5, sc);
        d.mesh.setMatrixAt(d.index, m.compose(pos, q, s));
        d.mesh.instanceMatrix.needsUpdate = true;
      },
      Ease.linear,
    );
  }

  // ---------------------------------------------------------------- frame

/** Spray up to `n` coins from a point: outward for losses, straight up for gains. */
  coinBurst(at: THREE.Vector3, n: number, loss: boolean): void {
    let spawned = 0;
    for (const c of this.fly) {
      if (spawned >= Math.min(n, 12)) break;
      if (c.t < c.life) continue;
      const a = (spawned / Math.max(1, Math.min(n, 12))) * Math.PI * 2 + this.time;
      const sp = loss ? 2.2 + (spawned % 3) * 0.6 : 0.5;
      c.x = at.x;
      c.y = at.y + 1;
      c.z = at.z;
      c.vx = Math.cos(a) * sp;
      c.vz = Math.sin(a) * sp;
      c.vy = loss ? 5.5 : 6 + (spawned % 3);
      c.t = 0;
      c.life = loss ? 0.9 : 0.6;
      c.spin = 6 + spawned;
      spawned++;
    }
  }

  private updateCoins(dt: number): void {
    let n = 0;
    for (const c of this.fly) {
      if (c.t >= c.life) continue;
      c.t += dt;
      c.vy -= 18 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      const k = 1 - Math.max(0, (c.t - c.life * 0.7) / (c.life * 0.3));
      InstancedProp.compose(_m, c.x, c.y, c.z, c.t * c.spin, Math.max(0.01, k));
      this.flyCoins.setMatrixAt(n++, _m);
    }
    this.flyCoins.setCount(n);
    this.flyCoins.commit();
  }

  update(dt: number): void {
    this.time += dt;
    this.updateCoins(dt);
    this.tweens.update(dt);
    for (const v of this.characters) {
      v.squash += (1 - v.squash) * Math.min(1, dt * 12);
      v.update(dt);
    }
    for (const m of this.mixers) m.update(dt);
    // star spin + bob
    if (this.starSpace && !this.hiddenStar) {
      this.starWorld(this.star.position);
      this.star.position.y += Math.sin(this.time * 2) * 0.12;
      this.star.rotation.y += dt * 1.6;
      this.star.visible = true;
    } else this.star.visible = false;
    // arrows pulse
    const pulse = 1 + Math.sin(this.time * 6) * 0.12;
    this.arrows.forEach((a, i) => a.scale.setScalar(this.arrowSel < 0 ? pulse : i === this.arrowSel ? pulse * 1.3 : 0.75));
    // clouds drift
    const b = this.def.cameraBounds;
    for (const c of this.clouds) {
      c.items.forEach((it, i) => {
        it.x += it.v * dt;
        if (it.x > b.max[0]! + 40) it.x = b.min[0]! - 40;
        InstancedProp.compose(_m, it.x, it.y, it.z, it.r, it.s);
        c.prop.setMatrixAt(i, _m);
      });
      c.prop.commit();
    }
    // bee circles above the castle
    this.beeT += dt * 0.35;
    const cx = 40;
    const cz = 0;
    this.bee.root.position.set(cx + Math.cos(this.beeT) * 9, 7 + Math.sin(this.beeT * 2.3) * 0.5, cz + Math.sin(this.beeT) * 6);
    this.bee.setYaw(this.beeT + Math.PI);
    this.bee.update(dt);
    // die spin while visible handled by Director
    this.cam.update(dt);
    this.rig.follow(this.cam.focus);
  }

  /** Compile shaders up front (avoids first-use hitches). */
  async compile(renderer: THREE.WebGLRenderer): Promise<void> {
    await renderer.compileAsync(this.scene, this.cam.camera);
  }

  dispose(): void {
    this.characters.forEach((c) => c.dispose());
    this.bee.dispose();
    this.clouds.forEach((c) => c.prop.dispose());
    this.coinPiles.dispose();
    this.flyCoins.dispose();
    this.die.dispose();
    this.board.dispose();
    this.rig.dispose();
  }
}
