import * as THREE from 'three';
import type { AssetRegistry } from '../assets/AssetRegistry';
import { AssetRegistry as Reg } from '../assets/AssetRegistry';
import { AnimatedView, type PlayOpts } from './AnimatedView';
import { CHARACTER_CLIPS, type AnimState } from './clipMap';
import { PLAYER_LOOKS, type ColorId } from '../config/palette';
import { createBlobShadow } from '../core/stage';
import { CHARACTERS, type CharacterId } from '../config/characters';

/** Accessory placement in model space (bind pose, model scale 1, model faces +Z). */
const ACCESSORY_POSE: Record<'Star' | 'Fruit' | 'Heart', { pos: [number, number, number]; rot: [number, number, number]; bone: string }> = {
  Star: { pos: [0, 1.15, 0.72], rot: [0, 0, 0], bone: 'Torso' },
  Fruit: { pos: [0, 3.05, 0.05], rot: [0, 0, 0.15], bone: 'Head' },
  Heart: { pos: [0.35, 3.0, 0.2], rot: [0, 0, -0.35], bone: 'Head' },
};

/** A recoloured character (bunny or person) with clip mapping and accessories (TDD §11). */
export class CharacterView extends AnimatedView {
  readonly color: ColorId;
  readonly character: CharacterId;
  readonly blob: THREE.Mesh;
  private accessories: THREE.Object3D[] = [];
  /** Procedural squash/stretch, applied after the mixer. */
  squash = 1;

  constructor(reg: AssetRegistry, color: ColorId, opts: { accessory?: boolean; character?: CharacterId } = {}) {
    const look = PLAYER_LOOKS[color];
    const def = CHARACTERS[opts.character ?? 'bunny'];
    super(reg, def.asset, { recolor: { Main: look.main, Main2: look.main2 } });
    this.color = color;
    this.character = def.id;
    this.blob = createBlobShadow(1.3);
    this.blob.position.y = 0.02;
    this.root.add(this.blob);
    if (def.accessories && look.accessory && opts.accessory !== false) this.addAccessory(look.accessory.asset, look.accessory.scale);
    this.play('idle');
  }

  private addAccessory(asset: 'Star' | 'Fruit' | 'Heart', scale: number) {
    const pose = ACCESSORY_POSE[asset];
    const model = this.model.userData.model;
    const bone = model.getObjectByName(pose.bone);
    // scale is the accessory's world scale; model space is the unscaled pack model (bunny scale 0.42)
    const acc = this.reg.instance(asset, { scale: 1, pivot: 'raw', castShadow: false });
    acc.position.set(...pose.pos);
    acc.rotation.set(...pose.rot);
    acc.scale.setScalar(scale / model.scale.x);
    model.add(acc);
    model.updateMatrixWorld(true);
    if (bone) bone.attach(acc);
    this.accessories.push(acc);
  }

  play(state: AnimState, opts: PlayOpts = {}): Promise<void> {
    return this.playClip(CHARACTER_CLIPS[state], opts);
  }

  override update(dt: number): void {
    super.update(dt);
    // procedural overrides AFTER the mixer (TDD §11.1)
    this.model.scale.set(1 / Math.sqrt(this.squash), this.squash, 1 / Math.sqrt(this.squash));
  }

  override dispose(): void {
    this.accessories.forEach((a) => Reg.disposeInstance(a));
    super.dispose();
  }
}

export class NpcView extends AnimatedView {
  constructor(reg: AssetRegistry, id: 'Bee' | 'Crab' | 'Enemy' | 'Skull', scale?: number) {
    super(reg, id, scale !== undefined ? { scale } : {});
    this.playClip(id === 'Bee' ? 'Flying' : 'Idle');
  }
}
