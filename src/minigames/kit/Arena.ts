/**
 * Arena helpers (TDD §15.4): tile floors via Autotile, camera framing, the shared player view sync.
 * Floor top is at y = 0 in arena space; one tile = 2 units.
 */
import * as THREE from 'three';
import type { AssetRegistry } from '../../assets/AssetRegistry';
import type { AssetId } from '../../assets/manifest.gen';
import { mergePlacements } from '../../assets/merge';
import { autotileIsland } from '../../board-view/Autotile';
import type { Body } from './physics';
import { Interp } from './Interp';
import type { MinigamePlayer } from '../Minigame';
import type { AnimState } from '../../players/clipMap';
import type { AudioBus } from '../../core/AudioBus';
import type { GrabState } from './grab';

/** Play grab / release sounds and clear the grab event queue (call once per render). */
export function grabSounds(g: GrabState | undefined, audio: AudioBus): void {
  if (!g) return;
  for (const e of g.events) audio.play(e.kind === 'grab' ? 'grab' : 'whoosh', { volume: e.kind === 'grab' ? 1 : 0.4 });
  g.events.length = 0;
}

export const ARENA_TILES_SHORT: AssetId[] = ['Cube_Grass_Corner', 'Cube_Grass_Side', 'Cube_Grass_Center'];
export const ARENA_TILES_TALL: AssetId[] = [
  'Cube_Grass_Corner_Tall',
  'Cube_Grass_CornerBottom_Tall',
  'Cube_Grass_Side_Tall',
  'Cube_Grass_SideBottom_Tall',
  'Cube_Grass_Center_Tall',
  'Cube_Grass_Bottom_Tall',
];

/** Floor of tiles covering cells [x0..x1]×[z0..z1], centred on the origin. Returns world half extents. */
export function buildFloor(
  reg: AssetRegistry,
  cols: number,
  rows: number,
  height: 1 | 2 = 2,
  holes: string[] = [],
): { group: THREE.Group; halfX: number; halfZ: number; dispose(): void } {
  const pieces = autotileIsland({ zone: 'meadow', top: 'grass', height, cells: [`0,0:${cols - 1},${rows - 1}`], holes });
  const ox = (cols - 1) / 2;
  const oz = (rows - 1) / 2;
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const list = pieces.map((p) => ({
    id: p.asset as AssetId,
    alt: p.alt,
    matrix: new THREE.Matrix4().compose(
      new THREE.Vector3((p.cell[0] - ox) * 2, p.cell[1] * 2 - 1, (p.cell[2] - oz) * 2),
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(p.rotY)),
      one,
    ),
  }));
  const merged = mergePlacements(reg, list);
  return { group: merged.group, halfX: cols, halfZ: rows, dispose: merged.dispose };
}

/** Point a camera so a w×d area around `center` fits, at the given pitch. */
export function frameArena(cam: THREE.PerspectiveCamera, halfX: number, halfZ: number, pitchDeg = 55, center = new THREE.Vector3(), margin = 1.2): void {
  const pitch = THREE.MathUtils.degToRad(pitchDeg);
  const vfov = THREE.MathUtils.degToRad(cam.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(cam.aspect, 1.2));
  const needV = (halfZ * Math.sin(pitch) + 1.5) * margin;
  const needH = halfX * margin;
  const dist = Math.max(needV / Math.tan(vfov / 2), needH / Math.tan(hfov / 2));
  cam.position.set(center.x, center.y + Math.sin(pitch) * dist, center.z + Math.cos(pitch) * dist);
  cam.lookAt(center);
  cam.updateProjectionMatrix();
}

/** Keeps a CharacterView in step with a logic Body: interpolated position, yaw, clip choice. */
export class BodyView {
  readonly interp = new Interp();
  private state: AnimState | null = null;
  private lastY = 0;
  hitFlash = 0;
  private vanished = false;

  /**
   * Call after render() for an eliminated player, with seconds since they were knocked out: they lie
   * fainted for `after` seconds, then shrink away. Returns true on the frame they disappear (for a poof).
   */
  vanish(sec: number, after = 3): boolean {
    const root = this.player.view.root;
    if (sec < after) return false;
    const k = Math.min(1, (sec - after) / 0.35);
    root.scale.setScalar(Math.max(0.001, 1 - k));
    if (k >= 1) root.visible = false;
    if (this.vanished) return false;
    this.vanished = true;
    return true;
  }

  constructor(readonly player: MinigamePlayer) {}

  snap(b: Body): void {
    this.interp.snap(b.x, b.y, b.z);
    this.player.view.root.position.set(b.x, b.y, b.z);
    this.player.view.setYaw(b.facing);
  }

  /** after each logic step */
  push(b: Body): void {
    this.interp.push(b.x, b.y, b.z);
  }

  /** `held`: being carried by another player (dangling pose, lifted a little) */
  render(b: Body, dt: number, alpha: number, override?: AnimState | null, held = false): void {
    const v = this.player.view;
    v.root.visible = b.alive || b.y > -20;
    v.root.position.set(this.interp.x(alpha), this.interp.y(alpha) + (held ? 0.45 : 0), this.interp.z(alpha));
    v.setYawTarget(b.facing, dt, 14);
    let s: AnimState;
    if (override) s = override;
    else if (held) s = 'jumpAir';
    else if (b.stun > 0) s = 'hit';
    else if (!b.grounded) s = 'jumpAir';
    else if (Math.hypot(b.vx, b.vz) > 0.8) s = 'run';
    else s = 'idle';
    if (s !== this.state) {
      if (this.state === 'jumpAir' && s !== 'jumpAir' && b.grounded) v.squash = 0.8;
      this.state = s;
      // 'dazed' (fainting) plays once and stays down; looping it made fallen players twitch on the ground
      void v.play(s, s === 'hit' ? { fade: 0.08 } : s === 'dazed' ? { once: true, hold: true } : {});
    }
    v.squash += (1 - v.squash) * Math.min(1, dt * 12);
    this.lastY = b.y;
    v.update(dt);
    v.blob.visible = b.grounded || b.y - this.lastY < 3;
  }
}
