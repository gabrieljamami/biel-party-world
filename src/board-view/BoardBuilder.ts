/**
 * Builds the static board: auto-tiled terrain and props merged per zone × material (D8),
 * instanced space discs, the path ribbon, bridges and the landmark props (TDD §8, §10.4, §19.2).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetRegistry, AssetInstance } from '../assets/AssetRegistry';
import type { AssetId } from '../assets/manifest.gen';
import { MANIFEST } from '../assets/manifest.gen';
import { variant } from '../assets/materials';
import { placementMatrix } from '../assets/placement';
import { scaleOf } from '../config/scales';
import type { BoardDef, SpaceType, ZoneId } from '../board/types';
import { autotile } from './Autotile';
import { SpaceLookup, terrainHeights, groundAt } from './coords';
import { discGeometry, discMaterials, DISC_HEIGHT } from '../assets/procedural/spaceDisc';
import { buildPathRibbon } from '../assets/procedural/pathRibbon';

export interface Landmarks {
  tower: AssetInstance;
  door: Map<string, AssetInstance>;
  lever: Map<string, AssetInstance>;
  cannon: Map<string, AssetInstance>;
  bouncer: Map<string, AssetInstance>;
  pipe: Map<string, AssetInstance>;
  chest: Map<string, AssetInstance>;
  crab: Map<string, AssetInstance>;
  crusher: Map<string, { block: AssetInstance; enemy: AssetInstance; restY: number }>;
  shop: Map<string, AssetInstance>;
  flag: AssetInstance | null;
}

export interface BuiltBoard {
  root: THREE.Group;
  look: SpaceLookup;
  heights: Map<string, number>;
  landmarks: Landmarks;
  /** per-space disc instance info, for flashes */
  discs: Map<string, { mesh: THREE.InstancedMesh; index: number }>;
  dispose(): void;
}

const LANDMARK_ASSETS: AssetId[] = [
  'Tower',
  'Door',
  'Lever',
  'Cannon',
  'Bouncer',
  'Pipe_End',
  'Chest',
  'Crab',
  'Cube_Bricks',
  'Enemy',
  'Goal_Flag',
  'Bridge_Modular_Center',
  'Arrow',
  'Star',
  'Coin',
  'Cloud_1',
  'Cloud_2',
  'Cloud_3',
  'Bee',
  'Skull',
];

export function boardAssetIds(def: BoardDef): AssetId[] {
  const ids = new Set<AssetId>(LANDMARK_ASSETS);
  for (const p of autotile(def.islands)) ids.add(p.asset as AssetId);
  for (const p of def.props) ids.add(p.asset as AssetId);
  for (const t of def.terrain ?? []) ids.add(t.asset as AssetId);
  return [...ids];
}

type MergeBucket = { material: THREE.Material; geos: THREE.BufferGeometry[]; zone: ZoneId; cast: boolean };

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const Y = new THREE.Vector3(0, 1, 0);

export function buildBoard(reg: AssetRegistry, def: BoardDef): BuiltBoard {
  const root = new THREE.Group();
  root.name = 'board';
  const owned: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] } = { geos: [], mats: [] };
  const buckets = new Map<string, MergeBucket>();
  const look = new SpaceLookup(def);
  const heights = terrainHeights(def);

  const addParts = (id: AssetId, world: THREE.Matrix4, zone: ZoneId, cast: boolean, alt = false) => {
    for (const part of reg.geometryParts(id)) {
      let mat: THREE.Material = part.material;
      if (alt && /^Green/.test(part.material.name)) mat = variant(part.material, 'alt');
      const key = `${zone}|${mat.uuid}|${cast ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) {
        b = { material: mat, geos: [], zone, cast };
        buckets.set(key, b);
      }
      const g = part.geometry.clone();
      g.applyMatrix4(_m.multiplyMatrices(world, part.matrix));
      b.geos.push(g);
    }
  };

  // --- terrain (receive only)
  for (const t of autotile(def.islands)) {
    _p.set(t.cell[0] * 2, t.cell[1] * 2, t.cell[2] * 2);
    _q.setFromAxisAngle(Y, THREE.MathUtils.degToRad(t.rotY));
    const world = new THREE.Matrix4().compose(_p, _q, _s);
    addParts(t.asset as AssetId, world, t.zone, false, t.alt);
  }
  for (const t of def.terrain ?? []) {
    _p.set(t.cell[0] * 2, t.cell[1] * 2, t.cell[2] * 2);
    _q.setFromAxisAngle(Y, THREE.MathUtils.degToRad(t.rotY ?? 0));
    addParts(t.asset as AssetId, new THREE.Matrix4().compose(_p, _q, _s), 'meadow', false);
  }

  const zoneAt = (x: number, z: number): ZoneId => {
    let best: ZoneId = 'meadow';
    let bd = Infinity;
    for (const s of def.spaces) {
      const d = (s.cell[0] * 2 - x) ** 2 + (s.cell[2] * 2 - z) ** 2;
      if (d < bd) {
        bd = d;
        best = s.zone;
      }
    }
    return best;
  };

  // --- static props (cast) — skinned ones become clones
  const animatedProps: AssetInstance[] = [];
  for (const p of def.props) {
    const id = p.asset as AssetId;
    const scale = p.scale ?? scaleOf(id);
    if (MANIFEST[id].rigged) {
      const inst = reg.instance(id, { scale, keepPivot: p.keepPivot ?? false });
      inst.position.set(...p.pos);
      inst.rotation.y = THREE.MathUtils.degToRad(p.rotY ?? 0);
      root.add(inst);
      animatedProps.push(inst);
      continue;
    }
    const world = placementMatrix(id, p.pos, p.rotY ?? 0, scale, p.keepPivot ?? false);
    addParts(id, world, zoneAt(p.pos[0], p.pos[2]), true);
  }

  // --- bridges between spaces
  for (const [a, b] of def.bridges ?? []) {
    const pa = look.get(a).clone();
    const pb = look.get(b).clone();
    pa.y -= 0.07;
    pb.y -= 0.07;
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    const d = pb.clone().sub(pa);
    const horiz = Math.hypot(d.x, d.z);
    const yaw = Math.atan2(-d.z, d.x); // align model +X with the travel direction
    const pitch = Math.atan2(d.y, horiz);
    const span = Math.hypot(horiz - 1.6, d.y) + 0.9; // cover the gap plus overlap onto both islands
    const m = new THREE.Matrix4()
      .makeTranslation(mid.x, mid.y - 0.05, mid.z)
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeRotationZ(pitch))
      .multiply(new THREE.Matrix4().makeScale(span / 3, 1, 0.8));
    addParts('Bridge_Modular_Center', m, zoneAt(mid.x, mid.z), true);
  }

  // --- merge buckets
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    owned.geos.push(merged);
    const mesh = new THREE.Mesh(merged, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.name = `merged:${b.zone}:${b.material.name}`;
    root.add(mesh);
  }

  // --- discs: one InstancedMesh per space type
  const discs = new Map<string, { mesh: THREE.InstancedMesh; index: number }>();
  const byType = new Map<SpaceType, string[]>();
  for (const s of def.spaces) {
    const list = byType.get(s.type) ?? [];
    list.push(s.id);
    byType.set(s.type, list);
  }
  for (const [type, ids] of byType) {
    const mats = discMaterials(type);
    owned.mats.push(...mats);
    const passing = type.startsWith('passing');
    const mesh = new THREE.InstancedMesh(discGeometry(passing), mats, ids.length);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.name = `discs:${type}`;
    ids.forEach((id, i) => {
      const p = look.get(id);
      _p.set(p.x, p.y - 0.07 + 0.01 + DISC_HEIGHT / 2, p.z);
      _q.setFromAxisAngle(Y, Math.PI / 2); // canvas "up" → screen up (−Z)
      mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
      discs.set(id, { mesh, index: i });
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    root.add(mesh);
  }

  // --- path ribbon
  const ribbonGeo = buildPathRibbon(def, look);
  owned.geos.push(ribbonGeo);
  const ribbonMat = new THREE.MeshStandardMaterial({ color: '#F4EBDC', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 });
  owned.mats.push(ribbonMat);
  const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbon.receiveShadow = true;
  ribbon.name = 'path-ribbon';
  root.add(ribbon);

  // --- landmarks
  const sideOf = (id: string, dist = 1.9, flip = false) => {
    const p = look.get(id);
    const d = look.dir(id);
    const left = new THREE.Vector3(-d.z, 0, d.x);
    if (flip) left.negate();
    for (const sgn of [1, -1]) {
      const c = p.clone().addScaledVector(left, dist * sgn);
      const h = groundAt(heights, c.x, c.z);
      if (h !== null && Math.abs(h - (p.y - 0.07)) < 0.1) {
        c.y = h;
        return { pos: c, facing: Math.atan2(-left.x * sgn, -left.z * sgn) };
      }
    }
    const c = p.clone().addScaledVector(d, -dist);
    c.y = p.y - 0.07;
    return { pos: c, facing: Math.atan2(d.x, d.z) };
  };
  const place = (id: AssetId, at: THREE.Vector3, yaw = 0, opts: { keepPivot?: boolean; scale?: number } = {}) => {
    const inst = reg.instance(id, opts);
    inst.position.copy(at);
    inst.rotation.y = yaw;
    root.add(inst);
    return inst;
  };
  const lm: Landmarks = {
    tower: place('Tower', new THREE.Vector3()),
    door: new Map(),
    lever: new Map(),
    cannon: new Map(),
    bouncer: new Map(),
    pipe: new Map(),
    chest: new Map(),
    crab: new Map(),
    crusher: new Map(),
    shop: new Map(),
    flag: null,
  };
  for (const s of def.spaces) {
    const p = look.get(s.id);
    const ground = p.clone();
    ground.y -= 0.07;
    if (s.id === def.startSpace) {
      const sd = sideOf(s.id, 2.1);
      lm.flag = place('Goal_Flag', sd.pos, sd.facing);
    }
    if (s.type === 'passing:door') {
      const d = look.dir(s.id);
      lm.door.set(s.id, place('Door', ground, Math.atan2(d.x, d.z)));
    }
    if (s.type === 'passing:shop') {
      const sd = sideOf(s.id, 1.8);
      lm.shop.set(s.id, place('Chest', sd.pos, sd.facing));
    }
    switch (s.event) {
      case 'lever_a': {
        const sd = sideOf(s.id, 1.6);
        lm.lever.set(s.id, place('Lever', sd.pos, sd.facing, { keepPivot: true }));
        break;
      }
      case 'cannon_launch': {
        const sd = sideOf(s.id, 2.0);
        lm.cannon.set(s.id, place('Cannon', sd.pos, sd.facing + Math.PI / 2));
        break;
      }
      case 'bouncer_up': {
        const sd = sideOf(s.id, 1.7);
        lm.bouncer.set(s.id, place('Bouncer', sd.pos, 0));
        break;
      }
      case 'pipe_tunnel': {
        const sd = sideOf(s.id, 1.7);
        lm.pipe.set(s.id, place('Pipe_End', sd.pos, 0));
        break;
      }
      case 'treasure_chest': {
        const sd = sideOf(s.id, 1.8);
        lm.chest.set(s.id, place('Chest', sd.pos, sd.facing));
        break;
      }
      case 'bridge_toll': {
        const next = look.get(s.next[0]!);
        const mid = p.clone().lerp(next, 0.5);
        mid.y = Math.max(p.y, next.y) - 0.07 + 0.15;
        const d = look.dir(s.id);
        lm.crab.set(s.id, place('Crab', mid, Math.atan2(-d.x, -d.z)));
        break;
      }
      case 'crusher_block': {
        const sd = sideOf(s.id, 1.9);
        const restY = ground.y + 3.2;
        const block = place('Cube_Bricks', new THREE.Vector3(ground.x, restY, ground.z), 0);
        block.scale.setScalar(0.7);
        const enemy = place('Enemy', new THREE.Vector3(), sd.facing + Math.PI);
        block.add(enemy);
        enemy.position.set(0, 1, 0);
        lm.crusher.set(s.id, { block, enemy, restY });
        break;
      }
    }
  }

  root.updateMatrixWorld(true);
  return {
    root,
    look,
    heights,
    landmarks: lm,
    discs,
    dispose() {
      owned.geos.forEach((g) => g.dispose());
      owned.mats.forEach((m) => {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      });
      root.removeFromParent();
    },
  };
}
