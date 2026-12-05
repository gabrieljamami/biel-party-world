/**
 * Biel (references: people/biel/*.jpeg). The bunny's chibi proportions and face, as a person:
 * black flat-top with a skin fade on the sides and back, thick straight eyebrows, light stubble
 * (moustache + chin), human ears, a silver hoop with a cross on his left ear.
 * Outfit: T-shirt in the slot colour (Main), lighter chest print (Main2), dark jeans, white sneakers.
 */
import * as THREE from 'three';
import { conform, mirrorX, patch, type PersonRecipe } from './kit';

const C = {
  skin: '#F0C3A0',
  hair: '#27232B',
  fade: '#7A6A62',
  brow: '#231F25',
  stubble: '#A08679',
  jeans: '#34405E',
  shoe: '#F4F2EE',
  sole: '#B9B3AA',
  silver: '#DCE1E8',
};

/** Hairline height on the front rim (hair above), fade line on the sides and back. */
const HAIRLINE_Y = 2.64;
const FADE_SIDE_Y = 2.22;
const FADE_BACK_Y = 1.8;

export const biel: PersonRecipe = {
  id: 'Biel',
  build(k) {
    k.removeMesh('Ears');

    k.material('Main_Light', C.skin);
    k.material('Skin', C.skin);
    k.material('Hair', C.hair);
    k.material('HairFade', C.fade);
    k.material('Brow', C.brow);
    k.material('Stubble', C.stubble);
    k.material('Jeans', C.jeans);
    k.material('Shoe', C.shoe);
    k.material('Sole', C.sole);
    k.material('Silver', C.silver);

    // the hood's inner lip around the face tucks behind the face, so the face reads as skin, not a mask
    const face = k.surface('Head', 'Main_Light');
    k.deform('Head', 'Main', (p) => {
      if (p.z < 0.25) return;
      const hit = face(p.x, p.y);
      if (hit && p.z > hit.point.z - 0.03) p.z = hit.point.z - 0.03;
    });

    // ---- flat-top, grown from the skull: a copy of the upper hood pushed outwards and lifted, with the
    // top cut flat (higher at the front, where the cut leans forward). Taken before the hood is split.
    const hairBottom = (z: number) => (z > 0.3 ? HAIRLINE_Y : z < -0.3 ? 2.36 : 2.42);
    k.shell(
      'Head',
      'Main',
      (t) => Math.max(t.a.y, t.b.y, t.c.y) > hairBottom(t.centroid.z) && t.centroid.y <= 2.97,
      'Hair',
      (p, n) => {
        // straight edge: vertices under the line come up to it and stay flush with the skull
        const line = hairBottom(p.z);
        if (p.y < line) p.y = line;
        const t = THREE.MathUtils.smoothstep(p.y, line, 2.95);
        p.addScaledVector(n, 0.025 + 0.2 * t);
        p.y += 0.34 * t * t;
        if (p.z > 0) p.z += 0.07 * t * Math.min(1, p.z / 0.7);
        const top = 3.16 + 0.1 * THREE.MathUtils.clamp((p.z + 0.6) / 1.4, 0, 1);
        if (p.y > top) p.y = top;
      },
    );

    // a row of short spikes along the front edge: the bristly texture of the cut
    for (let i = 0; i < 7; i++) {
      const x = -0.6 + i * 0.2;
      const g = new THREE.ConeGeometry(0.07, 0.16, 4).rotateY(Math.PI / 4).rotateX(0.7).rotateZ(-x * 0.3);
      g.translate(x, 3.26 + 0.012 * Math.cos(i * 2.1) - Math.abs(x) * 0.05, 0.72 - x * x * 0.25);
      k.add('Head', g, 'Hair', 'Head');
    }

    // ---- head: the hood becomes skin, a fade and the hairline; the tufts go (the flat-top covers them)
    k.split('Head', 'Main', (t) => {
      const c = t.centroid;
      if (c.y > 2.97) return null;
      if (c.y > HAIRLINE_Y) return 'Hair';
      const back = c.z < -0.3;
      if (c.y > (back ? FADE_BACK_Y : FADE_SIDE_Y) && c.z < 0.3) return 'HairFade';
      return 'Skin';
    });

    // eyes: a little narrower than the bunny's
    const EYE_Y = 2.25;
    for (const m of ['Black', 'White', 'EyeColor']) k.deform('Head', m, (p) => (p.y = EYE_Y + (p.y - EYE_Y) * 0.8));

    // ---- eyebrows: thick, straight, a touch higher at the outer end
    const brow = patch(
      [
        [0.15, 2.5],
        [0.58, 2.53],
        [0.6, 2.6],
        [0.16, 2.6],
      ],
      0.035,
    );
    const browL = conform(brow, face, 0.01);
    k.add('Head', browL, 'Brow', 'Head');
    k.add('Head', mirrorX(browL), 'Brow', 'Head');

    // ---- stubble: moustache and chin
    const moustache = patch([
      [0.0, 1.93],
      [0.13, 1.92],
      [0.27, 1.85],
      [0.22, 1.83],
      [0.11, 1.865],
      [0.0, 1.87],
      [-0.11, 1.865],
      [-0.22, 1.83],
      [-0.27, 1.85],
      [-0.13, 1.92],
    ]);
    k.add('Head', conform(moustache, face, 0.008), 'Stubble', 'Head');
    const chin = patch([
      [0.0, 1.765],
      [0.1, 1.76],
      [0.22, 1.72],
      [0.3, 1.64],
      [0.2, 1.585],
      [0.0, 1.565],
      [-0.2, 1.585],
      [-0.3, 1.64],
      [-0.22, 1.72],
      [-0.1, 1.76],
    ]);
    k.add('Head', conform(chin, face, 0.008), 'Stubble', 'Head');

    // ---- ears
    const ear = new THREE.SphereGeometry(1, 10, 8).scale(0.09, 0.2, 0.15).rotateZ(-0.12).translate(0.92, 2.12, -0.02);
    k.add('Head', ear, 'Skin', 'Head');
    k.add('Head', mirrorX(ear), 'Skin', 'Head');

    // ---- earring on his left ear (+X): a hoop through the lobe and a cross hanging from it
    const hoop = new THREE.TorusGeometry(0.055, 0.016, 6, 14).rotateY(Math.PI / 2).translate(0.99, 1.9, 0.0);
    k.add('Head', hoop, 'Silver', 'Head');
    const cross = [new THREE.BoxGeometry(0.035, 0.24, 0.035).translate(0.995, 1.73, 0), new THREE.BoxGeometry(0.035, 0.035, 0.15).translate(0.995, 1.78, 0)];
    for (const g of cross) k.add('Head', g, 'Silver', 'Head');

    // ---- outfit
    k.split('Body', 'Main', (t) => (t.centroid.y < 0.22 ? 'Shoe' : t.centroid.y < 0.62 ? 'Jeans' : undefined));
    k.split('Body', 'Main_Light', () => 'Sole');
    k.split('Body', 'Main2', () => 'Main'); // a plain T-shirt: no belly patch
    // short sleeves: forearms are skin
    k.split('Arms', 'Main', (t) => (Math.abs(t.centroid.x) > 0.9 ? 'Skin' : undefined));
  },
};
