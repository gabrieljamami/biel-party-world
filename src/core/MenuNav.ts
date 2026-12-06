/**
 * Drives store.menu from PlayerInput (TDD §13.2): discrete directions with repeat
 * (350 ms initial delay, 120 ms repeat), A picks, B cancels.
 */
import type { PlayerInput } from './input-types';
import { store, setMenuSelected, closeMenu, type Menu } from '../ui/store';
import type { AudioBus } from './AudioBus';

const FIRST = 0.35;
const REPEAT = 0.12;

export class DirRepeat {
  private dir = 0;
  private t = 0;
  /** returns -1/0/+1 steps this update for an axis value */
  step(axis: number, dt: number): number {
    const d = axis > 0.5 ? 1 : axis < -0.5 ? -1 : 0;
    if (d !== this.dir) {
      this.dir = d;
      this.t = FIRST;
      return d;
    }
    if (d === 0) return 0;
    this.t -= dt;
    if (this.t <= 0) {
      this.t = REPEAT;
      return d;
    }
    return 0;
  }
  reset(): void {
    this.dir = 0;
  }
}

export class MenuNav {
  private v = new DirRepeat();
  private h = new DirRepeat();
  private lastMenu = -1;

  constructor(private audio: AudioBus) {}

  /** Pick an option programmatically (mouse) */
  pick(menu: Menu, i: number): void {
    const o = menu.options[i];
    if (!o || o.disabled) {
      this.audio.play('back');
      return;
    }
    this.audio.play('select');
    if (store.menu.value?.id === menu.id) closeMenu();
    menu.onPick(i);
  }

  update(inputs: Readonly<PlayerInput>[], dt: number): void {
    const menu = store.menu.value;
    if (!menu) {
      this.lastMenu = -1;
      return;
    }
    if (menu.id !== this.lastMenu) {
      // swallow held directions / buttons from before the menu opened
      this.lastMenu = menu.id;
      this.v.reset();
      this.h.reset();
      return;
    }
    let mx = 0;
    let my = 0;
    let a = false;
    let b = false;
    for (const inp of inputs) {
      if (Math.abs(inp.move.x) > Math.abs(mx)) mx = inp.move.x;
      if (Math.abs(inp.move.y) > Math.abs(my)) my = inp.move.y;
      a ||= inp.a.pressed;
      b ||= inp.b.pressed;
    }
    const n = menu.options.length;
    const dv = -this.v.step(my, dt); // up = previous
    const dh = this.h.step(mx, dt);
    let move = 0;
    if (menu.onAdjust && dh) {
      menu.onAdjust(menu.selected, dh as -1 | 1);
      this.audio.play('blip');
    } else if (menu.columns && dh) {
      // grid: jump to the same row of the next / previous column, if it has one
      const rows = Math.ceil(n / menu.columns);
      const j = menu.selected + dh * rows;
      if (j >= 0 && j < n && !menu.options[j]!.disabled) {
        setMenuSelected(j);
        menu.onMove?.(j);
        this.audio.play('blip');
      }
    } else move = dv || dh;
    if (move && n > 0) {
      let i = menu.selected;
      for (let k = 0; k < n; k++) {
        i = (i + move + n) % n;
        if (!menu.options[i]!.disabled || menu.onAdjust) break;
      }
      if (i !== menu.selected) {
        setMenuSelected(i);
        menu.onMove?.(i);
        this.audio.play('blip');
      }
    }
    const cur = store.menu.value;
    if (!cur || cur.id !== menu.id) return;
    if (a) this.pick(cur, cur.selected);
    else if (b && cur.canCancel && cur.onCancel) {
      this.audio.play('back');
      closeMenu();
      cur.onCancel();
    }
  }
}
