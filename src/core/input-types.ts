/** Abstract per-slot input (PRD §9, TDD §13). Pure types, safe for logic code. */
export interface ButtonState {
  down: boolean;
  pressed: boolean;
  released: boolean;
}
export interface Vec2 {
  x: number;
  y: number;
}
export interface PlayerInput {
  move: Vec2; // x: right +, y: forward/up + (screen up = -Z in world)
  a: ButtonState;
  b: ButtonState;
  /** grab / hold another player (minigames) */
  c: ButtonState;
  pause: ButtonState;
}

export const NO_BUTTON: ButtonState = Object.freeze({ down: false, pressed: false, released: false });

export function emptyInput(): PlayerInput {
  return { move: { x: 0, y: 0 }, a: { ...NO_BUTTON }, b: { ...NO_BUTTON }, c: { ...NO_BUTTON }, pause: { ...NO_BUTTON } };
}

export function copyInput(src: PlayerInput, dst: PlayerInput = emptyInput()): PlayerInput {
  dst.move.x = src.move.x;
  dst.move.y = src.move.y;
  Object.assign(dst.a, src.a);
  Object.assign(dst.b, src.b);
  Object.assign(dst.c, src.c ?? NO_BUTTON);
  Object.assign(dst.pause, src.pause);
  return dst;
}

/** Edge tracker with press latching (a press and release between two ticks still reports pressed). */
export class ButtonTracker {
  private prev = false;
  readonly state: ButtonState = { down: false, pressed: false, released: false };

  update(downNow: boolean, latchedPress = false, latchedRelease = false): ButtonState {
    const s = this.state;
    s.pressed = (downNow && !this.prev) || latchedPress;
    s.released = (!downNow && this.prev) || (latchedRelease && !downNow && !s.pressed);
    s.down = downNow || latchedPress;
    this.prev = downNow;
    return s;
  }

  reset(): void {
    this.prev = false;
    this.state.down = this.state.pressed = this.state.released = false;
  }
}

/** Radial deadzone + rescale. */
export function deadzone(x: number, y: number, dz = 0.25): Vec2 {
  const m = Math.hypot(x, y);
  if (m < dz) return { x: 0, y: 0 };
  const s = Math.min(1, (m - dz) / (1 - dz)) / m;
  return { x: x * s, y: y * s };
}

export function normaliseDiagonal(x: number, y: number): Vec2 {
  const m = Math.hypot(x, y);
  return m > 1 ? { x: x / m, y: y / m } : { x, y };
}
