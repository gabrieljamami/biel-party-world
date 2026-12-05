/**
 * World-space HTML prompts (TDD §14.2): floating "+3" text, the step counter, name tags.
 * Positioned each frame by writing style.transform directly (no signals). Elements are pooled.
 */
import * as THREE from 'three';

const _v = new THREE.Vector3();

interface Floater {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  t: number;
  life: number;
  rise: number;
  active: boolean;
}

export class WorldPrompts {
  private root: HTMLDivElement;
  private floaters: Floater[] = [];
  private counter: HTMLDivElement;
  private counterTarget: THREE.Object3D | null = null;
  private tags: { el: HTMLDivElement; target: THREE.Object3D; offset: number }[] = [];
  private markers: { el: HTMLDivElement; edge: HTMLDivElement; target: THREE.Object3D; you: boolean; mode: string; hint?: () => 'above' | 'below' | null }[] = [];
  private w = 1;
  private h = 1;
  camera: THREE.Camera | null = null;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'world-layer';
    parent.appendChild(this.root);
    this.counter = document.createElement('div');
    this.counter.className = 'step-counter';
    this.counter.style.display = 'none';
    this.root.appendChild(this.counter);
  }

  private project(p: THREE.Vector3): { x: number; y: number; visible: boolean } {
    if (!this.camera) return { x: 0, y: 0, visible: false };
    _v.copy(p).project(this.camera);
    return { x: (_v.x * 0.5 + 0.5) * this.w, y: (-_v.y * 0.5 + 0.5) * this.h, visible: _v.z < 1 && _v.z > -1 };
  }

  float(text: string, at: THREE.Vector3, color = '#FFC83D', life = 1.1): void {
    let f = this.floaters.find((x) => !x.active);
    if (!f) {
      const el = document.createElement('div');
      el.className = 'floater';
      this.root.appendChild(el);
      f = { el, pos: new THREE.Vector3(), t: 0, life, rise: 1.2, active: false };
      this.floaters.push(f);
    }
    f.el.textContent = text;
    f.el.style.color = color;
    f.el.style.display = 'block';
    f.pos.copy(at);
    f.t = 0;
    f.life = life;
    f.active = true;
  }

  showCounter(target: THREE.Object3D | null, n = 0): void {
    this.counterTarget = target;
    if (!target) {
      this.counter.style.display = 'none';
      return;
    }
    this.counter.textContent = String(n);
    this.counter.style.display = 'flex';
  }

  setTags(entries: { target: THREE.Object3D; text: string; color: string }[]): void {
    this.tags.forEach((t) => t.el.remove());
    this.tags = entries.map((e) => {
      const el = document.createElement('div');
      el.className = 'name-tag';
      el.textContent = e.text;
      el.style.background = e.color;
      this.root.appendChild(el);
      return { el, target: e.target, offset: 2.1 };
    });
  }

  /**
   * Minigame player markers. `you` (human players): a name + arrow above the character, always shown.
   * Others: shown only when off-screen. Off-screen markers sit on the screen edge, arrow pointing at the player.
   */
  setMarkers(entries: { target: THREE.Object3D; text: string; color: string; you: boolean; hint?: () => 'above' | 'below' | null }[]): void {
    this.markers.forEach((m) => m.el.remove());
    this.markers = entries.map((e) => {
      const el = document.createElement('div');
      el.className = `player-marker${e.you ? ' you' : ' other'}`;
      el.style.setProperty('--pc', e.color);
      const name = document.createElement('div');
      name.className = 'pm-name';
      name.textContent = e.text;
      name.style.background = e.color;
      const arrow = document.createElement('div');
      arrow.className = 'pm-arrow';
      const edge = document.createElement('div');
      edge.className = 'pm-edge';
      el.append(name, arrow, edge);
      el.style.display = 'none';
      this.root.appendChild(el);
      return { el, edge, target: e.target, you: e.you, mode: '', ...(e.hint ? { hint: e.hint } : {}) };
    });
  }

  clear(): void {
    this.floaters.forEach((f) => {
      f.active = false;
      f.el.style.display = 'none';
    });
    this.showCounter(null);
    this.setTags([]);
    this.setMarkers([]);
  }

  private updateMarkers(): void {
    if (!this.camera || !this.markers.length) return;
    const w = this.w;
    const h = this.h;
    for (const m of this.markers) {
      const level = m.hint?.() ?? null;
      if ((!m.target.visible && !level) || !m.target.parent) {
        m.el.style.display = 'none';
        continue;
      }
      m.target.getWorldPosition(_v);
      _v.y += 2.35;
      _v.project(this.camera);
      if (level) {
        // on another level: pinned to the top / bottom edge, above / below where they are
        if (m.mode !== 'edge') {
          m.mode = 'edge';
          m.el.classList.add('edge');
        }
        m.el.style.display = 'flex';
        const hw = m.el.offsetWidth / 2;
        const hh = m.el.offsetHeight / 2;
        const x = Math.min(w - hw - 12, Math.max(hw + 12, (_v.x * 0.5 + 0.5) * w));
        const y = level === 'above' ? hh + 40 : h - hh - 40;
        m.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
        const ang = level === 'above' ? -Math.PI / 2 : Math.PI / 2;
        m.edge.style.transform = `translate(-50%, -50%) rotate(${ang}rad) translateX(${hh + 14}px)`;
        continue;
      }
      const behind = _v.z > 1;
      const on = !behind && Math.abs(_v.x) <= 0.97 && Math.abs(_v.y) <= 0.95;
      if (on) {
        if (!m.you) {
          m.el.style.display = 'none';
          continue;
        }
        if (m.mode !== 'on') {
          m.mode = 'on';
          m.el.classList.remove('edge');
        }
        m.el.style.display = 'flex';
        m.el.style.transform = `translate(${(_v.x * 0.5 + 0.5) * w}px, ${(-_v.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
        continue;
      }
      // off-screen: clamp the direction from the screen centre onto the edge
      let dx = _v.x * (w / 2);
      let dy = -_v.y * (h / 2);
      if (behind) {
        dx = -dx;
        dy = -dy;
      }
      if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dy = 1;
      const hw = m.el.offsetWidth / 2;
      const hh = m.el.offsetHeight / 2;
      const k = Math.min((w / 2 - hw - 34) / Math.max(1e-3, Math.abs(dx)), (h / 2 - hh - 34) / Math.max(1e-3, Math.abs(dy)));
      const x = w / 2 + dx * k;
      const y = h / 2 + dy * k;
      if (m.mode !== 'edge') {
        m.mode = 'edge';
        m.el.classList.add('edge');
      }
      m.el.style.display = 'flex';
      m.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      const ang = Math.atan2(dy, dx);
      const reach = Math.abs(Math.cos(ang)) * hw + Math.abs(Math.sin(ang)) * hh + 14;
      m.edge.style.transform = `translate(-50%, -50%) rotate(${ang}rad) translateX(${reach}px)`;
    }
  }

  update(dt: number): void {
    this.w = this.root.clientWidth || window.innerWidth;
    this.h = this.root.clientHeight || window.innerHeight;
    for (const f of this.floaters) {
      if (!f.active) continue;
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) {
        f.active = false;
        f.el.style.display = 'none';
        continue;
      }
      _v.copy(f.pos);
      _v.y += f.rise * Math.min(1, k * 1.6);
      const s = this.project(_v);
      f.el.style.opacity = String(k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25);
      f.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%) scale(${k < 0.12 ? 0.6 + k * 3.4 : 1})`;
    }
    if (this.counterTarget) {
      const p = this.counterTarget.getWorldPosition(new THREE.Vector3());
      p.y += 2.4;
      const s = this.project(p);
      this.counter.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    }
    for (const t of this.tags) {
      const p = t.target.getWorldPosition(new THREE.Vector3());
      p.y += t.offset;
      const s = this.project(p);
      t.el.style.display = s.visible ? 'block' : 'none';
      t.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    }
    this.updateMarkers();
  }
}
