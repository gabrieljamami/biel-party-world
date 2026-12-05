import * as THREE from 'three';

/**
 * Material canonicalisation (TDD §9.2, §10.3).
 * The pack reuses names with different colours, so the cache key is name + colour.
 */
const cache = new Map<string, THREE.MeshStandardMaterial>();
const variants = new Map<THREE.Material, Map<string, THREE.MeshStandardMaterial>>();
const hsl = { h: 0, s: 0, l: 0 };

export const SATURATION_LIFT = 1.12;
export const LIGHTNESS_LIFT = 1.04;

function key(mat: THREE.MeshStandardMaterial, doubleSided: boolean): string {
  const c = mat.color;
  return `${mat.name}|${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)}|${doubleSided ? 2 : 1}`;
}

export function canonical(src: THREE.Material, doubleSided = false): THREE.MeshStandardMaterial {
  const mat = src as THREE.MeshStandardMaterial;
  const k = key(mat, doubleSided);
  let out = cache.get(k);
  if (out) return out;
  const color = mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1);
  color.getHSL(hsl, THREE.SRGBColorSpace);
  color.setHSL(hsl.h, Math.min(1, hsl.s * SATURATION_LIFT), Math.min(1, hsl.l * LIGHTNESS_LIFT), THREE.SRGBColorSpace);
  out = new THREE.MeshStandardMaterial({
    name: mat.name,
    color,
    roughness: 0.8,
    metalness: 0,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (mat.map) out.map = mat.map;
  if (mat.name === 'Cloud') {
    // clouds sit outside the shadow frustum and read as dull grey under ACES: keep them bright and soft
    out.color.set('#ffffff');
    out.emissive.set('#c9d6ea');
    out.emissiveIntensity = 0.55;
    out.roughness = 1;
  }
  cache.set(k, out);
  return out;
}

/** A tinted variant of a canonical material (e.g. 'alt' = 6% darker grass for the checkerboard). */
export function variant(mat: THREE.MeshStandardMaterial, name: 'alt' | 'dark' | 'light'): THREE.MeshStandardMaterial {
  let m = variants.get(mat);
  if (!m) {
    m = new Map();
    variants.set(mat, m);
  }
  let v = m.get(name);
  if (!v) {
    v = mat.clone();
    const f = name === 'alt' ? 0.9 : name === 'dark' ? 0.75 : 1.15;
    v.color.multiplyScalar(f);
    v.name = `${mat.name}:${name}`;
    m.set(name, v);
  }
  return v;
}

/** Cache of simple coloured materials for procedural geometry. */
const flat = new Map<string, THREE.MeshStandardMaterial>();
export function flatMaterial(hex: string, opts: { roughness?: number; emissive?: string; transparent?: boolean } = {}) {
  const k = `${hex}|${opts.roughness ?? 0.8}|${opts.emissive ?? ''}|${opts.transparent ? 1 : 0}`;
  let m = flat.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness: opts.roughness ?? 0.8, metalness: 0 });
    if (opts.emissive) m.emissive.set(opts.emissive);
    if (opts.transparent) m.transparent = true;
    flat.set(k, m);
  }
  return m;
}

export function materialCacheSize(): number {
  return cache.size;
}
