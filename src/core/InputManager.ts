import {
  ButtonTracker,
  emptyInput,
  copyInput,
  deadzone,
  normaliseDiagonal,
  type PlayerInput,
} from './input-types';
import { load, save } from './storage';

export type DeviceRef = { kind: 'kb'; layout: 0 | 1 } | { kind: 'pad'; index: number } | { kind: 'none' };

export interface KbLayout {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  a: string[];
  b: string[];
  c: string[];
  pause: string[];
}
export type KbAction = keyof KbLayout;
export const KB_ACTIONS: KbAction[] = ['up', 'down', 'left', 'right', 'a', 'b', 'c', 'pause'];

const DEFAULT_LAYOUTS: [KbLayout, KbLayout] = [
  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], a: ['Space'], b: ['ShiftLeft'], c: ['KeyE'], pause: ['Escape'] },
  {
    up: ['ArrowUp'],
    down: ['ArrowDown'],
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    a: ['Enter', 'NumpadEnter'],
    b: ['ShiftRight'],
    c: ['ControlRight', 'Numpad0'],
    pause: [],
  },
];
const copyLayout = (l: KbLayout): KbLayout => Object.fromEntries(KB_ACTIONS.map((k) => [k, l[k].slice()])) as unknown as KbLayout;

/** The live key layouts (customisable from Options → Controles, saved in localStorage). */
export const KB_LAYOUTS: [KbLayout, KbLayout] = [copyLayout(DEFAULT_LAYOUTS[0]), copyLayout(DEFAULT_LAYOUTS[1])];
loadKeys();

function loadKeys(): void {
  const saved = load<{ l0: KbLayout | null; l1: KbLayout | null }>('keys', { l0: null, l1: null });
  [saved.l0, saved.l1].forEach((l, i) => {
    if (!l || !KB_ACTIONS.every((k) => Array.isArray(l[k]))) return;
    KB_LAYOUTS[i] = copyLayout(l);
  });
}

/** Bind `code` to one action of a layout; the key is taken away from any other action first. */
export function setKey(layout: 0 | 1, action: KbAction, code: string): void {
  for (const l of KB_LAYOUTS) for (const k of KB_ACTIONS) l[k] = l[k].filter((c) => c !== code);
  KB_LAYOUTS[layout][action] = [code];
  save('keys', { l0: KB_LAYOUTS[0], l1: KB_LAYOUTS[1] });
}

export function resetKeys(): void {
  KB_LAYOUTS[0] = copyLayout(DEFAULT_LAYOUTS[0]);
  KB_LAYOUTS[1] = copyLayout(DEFAULT_LAYOUTS[1]);
  save('keys', { l0: KB_LAYOUTS[0], l1: KB_LAYOUTS[1] });
}

const KEY_NAMES: Record<string, string> = {
  Space: 'Espaço',
  Enter: 'Enter',
  NumpadEnter: 'Enter (num)',
  ShiftLeft: 'Shift esq.',
  ShiftRight: 'Shift dir.',
  ControlLeft: 'Ctrl esq.',
  ControlRight: 'Ctrl dir.',
  AltLeft: 'Alt esq.',
  AltRight: 'Alt dir.',
  Escape: 'Esc',
  Tab: 'Tab',
  Backspace: 'Backspace',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: 'Ç',
  Quote: '~',
  BracketLeft: '´',
  BracketRight: '[',
  Backslash: ']',
  IntlBackslash: '\\',
  IntlRo: '/',
  Minus: '-',
  Equal: '=',
  Backquote: "'",
};

/** Human name of a KeyboardEvent.code (ABNT2-friendly). */
export function keyName(code: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code]!;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

/** First key of an action, or '—'. */
export function actionKey(layout: 0 | 1, action: KbAction): string {
  const c = KB_LAYOUTS[layout][action][0];
  return c ? keyName(c) : '—';
}

/** Key / button names for a device: move, A, B, C (for the on-screen controls list). */
export function deviceKeys(d: DeviceRef, bothLayouts = false): { move: string; a: string; b: string; c: string } {
  if (d.kind === 'pad') return { move: 'analógico / direcional', a: 'A', b: 'B', c: 'X ou Y' };
  if (d.kind !== 'kb') return { move: '', a: '', b: '', c: '' };
  const ls: (0 | 1)[] = bothLayouts ? [0, 1] : [d.layout];
  const join = (k: KbAction) =>
    ls
      .map((l) => KB_LAYOUTS[l][k][0])
      .filter((c): c is string => !!c)
      .map(keyName)
      .join(' / ') || '—';
  const move = ls.map((l) => ['up', 'left', 'down', 'right'].map((k) => actionKey(l, k as KbAction)).join(' ')).join(' / ');
  return { move, a: join('a'), b: join('b'), c: join('c') };
}

const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Tab']);

interface SlotTrackers {
  a: ButtonTracker;
  b: ButtonTracker;
  c: ButtonTracker;
  pause: ButtonTracker;
}

/** Player slots (up to 8; at most 6 humans: 2 keyboard layouts + 4 pads). */
export const MAX_SLOTS = 8;
const trackers = (): SlotTrackers => ({ a: new ButtonTracker(), b: new ButtonTracker(), c: new ButtonTracker(), pause: new ButtonTracker() });

export interface InputLogEntry {
  tick: number;
  slot: number;
  input: PlayerInput;
}
export type InputLog = InputLogEntry[];

/** Turns keyboard + gamepads into PlayerInput per slot (TDD §13.1). */
export class InputManager {
  private down = new Set<string>();
  private latchedPress = new Set<string>();
  private latchedRelease = new Set<string>();
  private devices: DeviceRef[] = Array.from({ length: MAX_SLOTS }, () => ({ kind: 'none' }) as DeviceRef);
  private inputs: PlayerInput[] = Array.from({ length: MAX_SLOTS }, emptyInput);
  private trackers: SlotTrackers[] = Array.from({ length: MAX_SLOTS }, trackers);
  private cpu: (null | (() => PlayerInput))[] = Array.from({ length: MAX_SLOTS }, () => null);
  /** Device-level trackers for join flow / menus (independent of slot binding). */
  private devTrackers = new Map<string, SlotTrackers>();
  private devInputs = new Map<string, PlayerInput>();
  private recording: InputLog | null = null;
  private replayLog: Map<string, PlayerInput> | null = null;
  private padIndexes: number[] = [];
  onPadDisconnect: ((index: number) => void) | null = null;
  /** Fired on any key / pad button (audio unlock etc). */
  onAnyInput: (() => void) | null = null;
  enabled = true;

  constructor(private target: Window = window) {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
    target.addEventListener('gamepaddisconnected', ((e: GamepadEvent) => {
      if (this.devices.some((d) => d.kind === 'pad' && d.index === e.gamepad.index))
        this.onPadDisconnect?.(e.gamepad.index);
    }) as EventListener);
  }

  /** next key press goes here instead of the game (key rebinding) */
  private capture: ((code: string) => void) | null = null;

  /** Send the next key press to `cb` (Escape included) and not to the game. */
  captureKey(cb: ((code: string) => void) | null): void {
    this.capture = cb;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
    if (this.capture) {
      e.preventDefault();
      if (e.repeat) return;
      const cb = this.capture;
      this.capture = null;
      cb(e.code);
      return;
    }
    if (PREVENT.has(e.code)) e.preventDefault();
    if (!e.repeat) {
      this.down.add(e.code);
      this.latchedPress.add(e.code);
      this.onAnyInput?.();
    }
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.down.delete(e.code);
    this.latchedRelease.add(e.code);
  };
  private onBlur = () => {
    this.down.clear();
    this.latchedPress.clear();
  };

  bind(slot: number, device: DeviceRef): void {
    this.devices[slot] = device;
    const t = this.trackers[slot]!;
    t.a.reset();
    t.b.reset();
    t.c.reset();
    t.pause.reset();
  }

  device(slot: number): DeviceRef {
    return this.devices[slot]!;
  }

  setCpu(slot: number, policy: (() => PlayerInput) | null): void {
    this.cpu[slot] = policy;
  }

  isLayoutBound(layout: 0 | 1): boolean {
    return this.devices.some((d) => d.kind === 'kb' && d.layout === layout);
  }

  private kbKeys(layout: 0 | 1, slotHasBoth: boolean): KbLayout {
    if (!slotHasBoth) return KB_LAYOUTS[layout];
    const a = KB_LAYOUTS[0];
    const b = KB_LAYOUTS[1];
    return {
      up: [...a.up, ...b.up],
      down: [...a.down, ...b.down],
      left: [...a.left, ...b.left],
      right: [...a.right, ...b.right],
      a: [...a.a, ...b.a],
      b: [...a.b, ...b.b],
      c: [...a.c, ...b.c],
      pause: [...a.pause, ...b.pause],
    };
  }

  private anyDown(codes: string[]) {
    return codes.some((c) => this.down.has(c));
  }
  private anyLatched(codes: string[]) {
    return codes.some((c) => this.latchedPress.has(c));
  }
  private anyLatchedRelease(codes: string[]) {
    return codes.some((c) => this.latchedRelease.has(c));
  }

  private readKb(keys: KbLayout, t: SlotTrackers, out: PlayerInput) {
    const x = (this.anyDown(keys.right) ? 1 : 0) - (this.anyDown(keys.left) ? 1 : 0);
    const y = (this.anyDown(keys.up) ? 1 : 0) - (this.anyDown(keys.down) ? 1 : 0);
    const m = normaliseDiagonal(x, y);
    out.move.x = m.x;
    out.move.y = m.y;
    Object.assign(out.a, t.a.update(this.anyDown(keys.a), this.anyLatched(keys.a), this.anyLatchedRelease(keys.a)));
    Object.assign(out.b, t.b.update(this.anyDown(keys.b), this.anyLatched(keys.b), this.anyLatchedRelease(keys.b)));
    Object.assign(out.c, t.c.update(this.anyDown(keys.c), this.anyLatched(keys.c), this.anyLatchedRelease(keys.c)));
    Object.assign(out.pause, t.pause.update(this.anyDown(keys.pause), this.anyLatched(keys.pause)));
  }

  private readPad(pad: Gamepad | null | undefined, t: SlotTrackers, out: PlayerInput) {
    if (!pad) {
      out.move.x = out.move.y = 0;
      Object.assign(out.a, t.a.update(false));
      Object.assign(out.b, t.b.update(false));
      Object.assign(out.c, t.c.update(false));
      Object.assign(out.pause, t.pause.update(false));
      return;
    }
    const btn = (i: number) => !!pad.buttons[i]?.pressed;
    let { x, y } = deadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    y = -y;
    if (btn(12)) y = 1;
    if (btn(13)) y = -1;
    if (btn(14)) x = -1;
    if (btn(15)) x = 1;
    const m = normaliseDiagonal(x, y);
    out.move.x = m.x;
    out.move.y = m.y;
    Object.assign(out.a, t.a.update(btn(0)));
    Object.assign(out.b, t.b.update(btn(1)));
    Object.assign(out.c, t.c.update(btn(2) || btn(3)));
    Object.assign(out.pause, t.pause.update(btn(9)));
  }

  private pads(): (Gamepad | null)[] {
    try {
      return navigator.getGamepads ? [...navigator.getGamepads()] : [];
    } catch {
      return [];
    }
  }

  /** Once per fixed tick, BEFORE logic. */
  sample(tick: number): void {
    const pads = this.pads();
    this.padIndexes = pads.filter((p): p is Gamepad => !!p && p.mapping === 'standard').map((p) => p.index);
    const singleKb = !this.isLayoutBound(1);
    for (let slot = 0; slot < MAX_SLOTS; slot++) {
      const out = this.inputs[slot]!;
      const replay = this.replayLog?.get(`${tick}:${slot}`);
      if (replay) {
        copyInput(replay, out);
        continue;
      }
      const cpu = this.cpu[slot];
      if (cpu) {
        copyInput(cpu(), out);
      } else if (!this.enabled) {
        copyInput(emptyInput(), out);
      } else {
        const d = this.devices[slot]!;
        const t = this.trackers[slot]!;
        if (d.kind === 'kb') this.readKb(this.kbKeys(d.layout, d.layout === 0 && singleKb), t, out);
        else if (d.kind === 'pad') this.readPad(pads[d.index], t, out);
        else copyInput(emptyInput(), out);
      }
      if (this.recording && !cpu) this.recording.push({ tick, slot, input: copyInput(out) });
    }
    // device-level inputs (join flow, menus)
    for (const layout of [0, 1] as const) this.readDevice(`kb${layout}`, (t, o) => this.readKb(KB_LAYOUTS[layout], t, o));
    for (const idx of this.padIndexes) this.readDevice(`pad${idx}`, (t, o) => this.readPad(pads[idx], t, o));
    this.latchedPress.clear();
    this.latchedRelease.clear();
  }

  private readDevice(key: string, read: (t: SlotTrackers, out: PlayerInput) => void) {
    let t = this.devTrackers.get(key);
    let o = this.devInputs.get(key);
    if (!t || !o) {
      t = trackers();
      o = emptyInput();
      this.devTrackers.set(key, t);
      this.devInputs.set(key, o);
    }
    read(t, o);
  }

  get(slot: number): Readonly<PlayerInput> {
    return this.inputs[slot]!;
  }

  /** Raw per-device input, for the "Press A to join" flow and menus. */
  deviceInputs(): { device: DeviceRef; input: Readonly<PlayerInput> }[] {
    const out: { device: DeviceRef; input: PlayerInput }[] = [];
    for (const [key, input] of this.devInputs) {
      const device: DeviceRef = key.startsWith('kb')
        ? { kind: 'kb', layout: Number(key.slice(2)) as 0 | 1 }
        : { kind: 'pad', index: Number(key.slice(3)) };
      if (device.kind === 'pad' && !this.padIndexes.includes(device.index)) continue;
      out.push({ device, input });
    }
    return out;
  }

  connectedPads(): number[] {
    return this.padIndexes.slice();
  }

  record(): InputLog {
    this.recording = [];
    return this.recording;
  }

  replay(log: InputLog): void {
    this.replayLog = new Map(log.map((e) => [`${e.tick}:${e.slot}`, e.input]));
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
  }
}

export function sameDevice(a: DeviceRef, b: DeviceRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'kb' && b.kind === 'kb') return a.layout === b.layout;
  if (a.kind === 'pad' && b.kind === 'pad') return a.index === b.index;
  return a.kind === 'none';
}

export function deviceLabel(d: DeviceRef): string {
  if (d.kind === 'kb') return d.layout === 0 ? 'Teclado (WASD)' : 'Teclado (setas)';
  if (d.kind === 'pad') return `Controle ${d.index + 1}`;
  return '—';
}
