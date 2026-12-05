import * as THREE from 'three';
import type { SpaceType } from '../../board/types';
import { drawSpaceIcon } from './iconCanvas';
import { SPACE_COLORS } from '../../config/palette';

export const DISC_HEIGHT = 0.12;
const SIDE: Record<SpaceType, string> = {
  blue: '#1F6FC4',
  red: '#B8322B',
  event: '#2C9A47',
  lucky: '#2C9A47',
  item: '#2C9A47',
  duel: '#2C9A47',
  chance: '#B92B3B',
  hazard: '#8C2420',
  'passing:star': '#C9952C',
  'passing:shop': '#C9952C',
  'passing:door': '#C9952C',
};

const geoCache = new Map<string, THREE.CylinderGeometry>();
export function discGeometry(passing: boolean): THREE.CylinderGeometry {
  const k = passing ? 'p' : 'l';
  let g = geoCache.get(k);
  if (!g) {
    g = passing ? new THREE.CylinderGeometry(0.55, 0.58, DISC_HEIGHT, 28) : new THREE.CylinderGeometry(0.78, 0.82, DISC_HEIGHT, 32);
    geoCache.set(k, g);
  }
  return g;
}

/** Materials for a disc: [side, top, bottom] matching CylinderGeometry groups. Owned by the caller. */
export function discMaterials(type: SpaceType): THREE.Material[] {
  const tex = new THREE.CanvasTexture(drawSpaceIcon(type));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0 });
  const side = new THREE.MeshStandardMaterial({ color: SIDE[type], roughness: 0.6 });
  return [side, top, side];
}

export { SPACE_COLORS };
