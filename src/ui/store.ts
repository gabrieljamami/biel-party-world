/** UI signals (TDD §14.1). Game writes, components read. Components never import the rules engine. */
import { signal } from '@preact/signals';
import type { ColorId } from '../config/palette';
import type { CharacterId } from '../config/characters';
import type { ItemId } from '../config/balance';
import type { MinigameFormat } from '../board/types';
import type { DeviceRef } from '../core/InputManager';

export type Screen = 'boot' | 'title' | 'setup' | 'board' | 'minigame' | 'results';

export interface HudPlayer {
  slot: number;
  name: string;
  color: ColorId;
  character: CharacterId;
  portrait: string;
  coins: number;
  stars: number;
  items: ItemId[];
  active: boolean;
  rank: number;
  cpu: boolean;
  mark: 'blue' | 'red' | 'green' | null;
}

export interface MenuOption {
  label: string;
  value: string | number | boolean;
  disabled?: boolean;
  icon?: string;
  hint?: string;
  /** key name shown as a keycap at the right of the row (controls menu) */
  keycap?: string;
}

export interface Menu {
  id: number;
  slot: number;
  title: string;
  text?: string;
  options: MenuOption[];
  selected: number;
  /** layout hint */
  style?: 'list' | 'row' | 'junction' | 'yesno';
  canCancel?: boolean;
  onPick: (i: number) => void;
  onCancel?: () => void;
  /** left/right on a row adjusts a value instead of moving (options sliders) */
  onAdjust?: (i: number, dir: -1 | 1) => void;
  /** rows a mouse click adjusts instead of picking (default: all but the last) */
  adjustable?: (i: number) => boolean;
  /** grid: options flow down, then across this many columns; left/right jumps a column */
  columns?: number;
  /** called when the selection moves */
  onMove?: (i: number) => void;
  /** -1 = any device / P1 */
  /** online guest: a copy of the host's menu (display only; picks go to the host) */
  remote?: boolean;
}

export interface Banner {
  key: number;
  text: string;
  sub?: string;
  color?: string;
  big?: boolean;
}

export interface SetupSlot {
  control: 'human' | 'cpu';
  device: string; // label
  difficulty: 'easy' | 'normal' | 'hard';
  color: ColorId;
  character: CharacterId;
  name: string;
  /** typed by the player: kept when the colour or character changes */
  customName?: boolean;
  /** online: the guest computer (peer id) and its local device key (kb0, pad1…) playing this slot */
  peer?: string;
  dev?: string;
}

export interface SetupState {
  /** always 8 entries; only the first `count` play */
  slots: SetupSlot[];
  /** number of players (4–8) */
  count: number;
  rounds: number;
  bonusStars: boolean;
  row: number;
  message: string;
  /** minigame mode (title → "Minijogos"): no board match, rounds and bonus stars are hidden */
  freePlay?: boolean;
}

export interface MinigameUi {
  phase: 'select' | 'intro' | 'countdown' | 'play' | 'finish' | 'result';
  title: string;
  format: MinigameFormat;
  instructions: string;
  controls: { a?: string; b?: string; c?: string; move?: string };
  teams: [number[], number[]];
  ready: boolean[];
  practice: boolean[];
  rouletteNames: string[];
  rouletteIndex: number;
  countdown: string;
  timer: number;
  scores: (string | number)[];
  result: { placements: number[][]; winners: number[]; deltas: number[] } | null;
  loading: number;
  /** the real keys / buttons of each human player, for the on-screen controls list */
  keyHelp: KeyHelp[];
}

export interface KeyHelp {
  slot: number;
  device: DeviceRef;
  /** a lone keyboard player also answers to the second layout's keys */
  both: boolean;
}

export interface ResultsUi {
  phase: 'bonus' | 'podium';
  bonus: { title: string; slots: number[]; values: number[]; revealed: boolean }[];
  ranking: number[];
  stats: { slot: number; coins: number; stars: number; minigameCoins: number; maxCoins: number; eventLandings: number; spacesMoved: number }[];
}

/** Online room status (null = offline). */
export interface NetUi {
  role: 'host' | 'guest';
  /** room code ('' while creating) */
  code: string;
  status: 'connecting' | 'open';
  /** connected guests with their number and ping (ms) */
  peers: { id: string; n: number; ping: number }[];
  /** guest: my number and peer id */
  myN: number;
  myId: string;
  /** link friends can open to join */
  link: string;
}

export interface Options {
  master: number;
  music: number;
  sfx: number;
  shake: boolean;
  textSpeed: 'normal' | 'fast';
  fastForward: boolean;
  performance: boolean;
}

export const store = {
  screen: signal<Screen>('boot'),
  loading: signal<{ progress: number; label: string } | null>({ progress: 0, label: 'Carregando…' }),
  hud: signal<HudPlayer[]>([]),
  round: signal<{ round: number; total: number } | null>(null),
  banner: signal<Banner | null>(null),
  toast: signal<{ key: number; text: string } | null>(null),
  menu: signal<Menu | null>(null),
  dieStrip: signal<{ slot: number; faces: number[]; highlight: number | null } | null>(null),
  turnOrder: signal<{ rolls: number[]; order: number[] } | null>(null),
  setup: signal<SetupState | null>(null),
  minigame: signal<MinigameUi | null>(null),
  results: signal<ResultsUi | null>(null),
  paused: signal(false),
  optionsOpen: signal(false),
  options: signal<Options>({ master: 0.8, music: 0.5, sfx: 0.8, shake: true, textSpeed: 'normal', fastForward: false, performance: false }),
  mapMode: signal(false),
  titleSelected: signal(0),
  icons: signal<Record<string, string>>({}),
  hint: signal<string | null>(null),
  pauseSelected: signal(0),
  stateName: signal('Boot'),
  pickHint: signal<string | null>(null),
  /** setup: slot whose name field has keyboard focus (-1 none) */
  setupEditName: signal(-1),
  /** bumped when key bindings change, so key labels re-render */
  keysVersion: signal(0),
  /** minigame mode (title → "Minijogos"): no board HUD, no coins at stake */
  freePlay: signal(false),
  /** last two minigames played, newest first (board sidebar) */
  recentGames: signal<{ title: string; winners: number[]; format: MinigameFormat }[]>([]),
  /** online room (null offline) */
  net: signal<NetUi | null>(null),
  /** "enter a room code" dialog (null closed) */
  netJoin: signal<{ code: string; error: string } | null>(null),
  /** online: "leave the room?" dialog */
  netLeave: signal(false),
  /** online: big status line ("Conectando…", "Aguardando jogadores…") */
  netStatus: signal<string | null>(null),
};

/** Callbacks the UI may invoke (mouse). Set by game states; components never import rules. */
export const uiActions: Record<string, (...args: never[]) => void> = {};

let bannerKey = 0;
export function showBanner(text: string, sub?: string, color?: string, big = false): void {
  store.banner.value = { key: ++bannerKey, text, ...(sub ? { sub } : {}), ...(color ? { color } : {}), big };
}
export function clearBanner(): void {
  store.banner.value = null;
}

let toastKey = 0;
export function showToast(text: string): void {
  store.toast.value = { key: ++toastKey, text };
}

export function patchHud(slot: number, patch: Partial<HudPlayer>): void {
  store.hud.value = store.hud.value.map((h) => (h.slot === slot ? { ...h, ...patch } : h));
}

let menuId = 0;
export function openMenu(m: Omit<Menu, 'id' | 'selected'> & { selected?: number }): Menu {
  const firstEnabled = Math.max(0, m.options.findIndex((o) => !o.disabled));
  const menu: Menu = { ...m, id: ++menuId, selected: m.selected ?? firstEnabled };
  store.menu.value = menu;
  return menu;
}
export function closeMenu(): void {
  // an online guest's copy of the host's menu closes when the host's does
  if (store.menu.value?.remote) return;
  store.menu.value = null;
}
export function setMenuSelected(i: number): void {
  const m = store.menu.value;
  if (!m) return;
  store.menu.value = { ...m, selected: i };
}
