import * as THREE from 'three';

/** BoxGeometry face order: +x, -x, +y, -y, +z, -z. A standard die: opposite faces sum to 7. */
const STANDARD = [3, 4, 2, 5, 1, 6];
/** Euler (x, y) that turns each box face towards +z (the camera side). */
const FACE_ROT: [number, number][] = [
  [0, -Math.PI / 2],
  [0, Math.PI / 2],
  [Math.PI / 2, 0],
  [-Math.PI / 2, 0],
  [0, 0],
  [0, Math.PI],
];

/**
 * Die block: a box with a 3x2 canvas atlas, one number per face (TDD §10.4). Every face keeps its
 * own number; showing a value turns the cube so that face looks at the camera and highlights it.
 */
export class DieBlock {
  readonly mesh: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private faceValues: number[] = STANDARD.slice();
  private shown = '';

  constructor() {
    this.canvas.width = 768;
    this.canvas.height = 512;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    // remap each face's UVs into its atlas cell (4 verts per face)
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let face = 0; face < 6; face++) {
      const cx = face % 3;
      const cy = Math.floor(face / 3);
      for (let v = 0; v < 4; v++) {
        const i = face * 4 + v;
        uv.setXY(i, (cx + uv.getX(i)) / 3, 1 - (cy + 1 - uv.getY(i)) / 2);
      }
    }
    const mat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.45 });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = true;
    this.setProfile([1, 2, 3, 4, 5, 6]);
  }

  /** Six face values. The plain 1–6 set uses the standard layout (opposite faces sum to 7). */
  setProfile(values: number[]): void {
    const sorted = values.slice(0, 6).sort((a, b) => a - b).join(',');
    this.faceValues = sorted === '1,2,3,4,5,6' ? STANDARD.slice() : values.slice(0, 6);
    this.draw(-1, -1);
  }

  /** Turn the face showing `value` to the camera and highlight it. A value no face has (a double-die total) is printed on the front face. */
  show(value: number): void {
    const face = this.faceValues.indexOf(value);
    if (face >= 0) {
      this.draw(face, -1);
      this.mesh.rotation.set(FACE_ROT[face]![0], FACE_ROT[face]![1], 0);
    } else {
      this.draw(4, value);
      this.mesh.rotation.set(0, 0, 0);
    }
  }

  private draw(highlight: number, frontOverride: number) {
    const key = `${highlight}:${frontOverride}:${this.faceValues.join(',')}`;
    if (key === this.shown) return;
    this.shown = key;
    const ctx = this.canvas.getContext('2d')!;
    for (let face = 0; face < 6; face++) {
      const x = (face % 3) * 256;
      const y = Math.floor(face / 3) * 256;
      ctx.fillStyle = '#E8453C';
      ctx.fillRect(x, y, 256, 256);
      ctx.fillStyle = '#C7302A';
      ctx.fillRect(x, y, 256, 18);
      ctx.fillRect(x, y + 238, 256, 18);
      ctx.fillRect(x, y, 18, 256);
      ctx.fillRect(x + 238, y, 18, 256);
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, x + 40, y + 40, 176, 176, 34);
      ctx.fill();
      const v = face === 4 && frontOverride >= 0 ? frontOverride : (this.faceValues[face] ?? face + 1);
      ctx.fillStyle = face === highlight ? '#E8453C' : '#2a2a2a';
      ctx.font = '900 150px "Fredoka", "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(v), x + 128, y + 138);
    }
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
