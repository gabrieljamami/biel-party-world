import * as THREE from 'three';

/** Keys are material names in Character.gltf (TDD §11.2). Main_Light (skin) is never recoloured. */
export type Recolor = Partial<Record<'Main' | 'Main2', string>>;

/**
 * Clone only the materials named in `recolor`, once per instance. Returns the clones so the
 * owner can dispose them (registry-owned materials are never disposed).
 */
export function applyRecolor(root: THREE.Object3D, recolor: Recolor): THREE.Material[] {
  const clones = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material): THREE.Material => {
      const hex = recolor[m.name as keyof Recolor];
      if (!hex) return m;
      let c = clones.get(m);
      if (!c) {
        const cm = (m as THREE.MeshStandardMaterial).clone();
        cm.color.set(hex);
        c = cm;
        clones.set(m, c);
      }
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  return [...clones.values()];
}
