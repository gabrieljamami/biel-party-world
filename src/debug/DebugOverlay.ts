/** F1 overlay (TDD §20): FPS, frame ms, draw calls, triangles, memory, state, seed, tick. */
import type * as THREE from 'three';
import type { Loop } from '../core/Loop';
import { store } from '../ui/store';

export class DebugOverlay {
  private el = document.createElement('div');
  visible = false;
  seed = '';
  private acc = 0;

  constructor(
    parent: HTMLElement,
    private renderer: THREE.WebGLRenderer,
    private loop: Loop,
  ) {
    this.el.className = 'debug-overlay';
    this.el.style.display = 'none';
    parent.appendChild(this.el);
    addEventListener('keydown', (e) => {
      if (e.code === 'F1') {
        e.preventDefault();
        this.visible = !this.visible;
        this.el.style.display = this.visible ? 'block' : 'none';
      }
    });
  }

  /** call after render */
  frame(dt: number): void {
    if (!this.visible) return;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    const i = this.renderer.info;
    this.el.textContent =
      `fps ${this.loop.fps.toFixed(0)}  frame ${this.loop.frameMs.toFixed(1)} ms  tick ${this.loop.tick}\n` +
      `calls ${i.render.calls}  tris ${i.render.triangles}  geos ${i.memory.geometries}  tex ${i.memory.textures}  progs ${i.programs?.length ?? 0}\n` +
      `state ${store.stateName.value}  seed ${this.seed}`;
  }
}
