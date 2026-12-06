/**
 * Party Setup (PRD §8): 4–8 slots (Human/CPU), colour, "Press A to join", CPU difficulty,
 * rounds 5/10/15/20, bonus stars, typed names. Rows: one per slot, then players / rounds / bonus /
 * start / back.
 */
import type { Game, GameStateNode } from '../Game';
import { store, uiActions, type SetupState as SetupUi, type SetupSlot } from '../../ui/store';
import { DirRepeat } from '../MenuNav';
import { deviceLabel, sameDevice, type DeviceRef } from '../InputManager';
import type { PlayerInput } from '../input-types';
import { PLAYER_LOOKS, SLOT_COLORS, MIN_PLAYERS, MAX_PLAYERS, type ColorId } from '../../config/palette';
import { MAX_SLOTS } from '../InputManager';
import { CHARACTERS, CHARACTER_IDS, type CharacterId } from '../../config/characters';
import type { Difficulty, MatchConfig } from '../../board/types';

const ROUNDS = [5, 10, 15, 20];

/** The name a slot gets when the player has not typed one: the person's name, or the bunny's colour name. */
export const defaultName = (color: ColorId, character: CharacterId) => CHARACTERS[character].name ?? PLAYER_LOOKS[color].name;
const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];
/** Row layout after the slot rows. */
export const setupRows = (count: number) => ({ players: count, rounds: count + 1, bonus: count + 2, start: count + 3, back: count + 4, total: count + 5 });

export interface MatchSetup {
  cfg: MatchConfig;
  devices: DeviceRef[];
  /** minigame mode: pick minigames from a menu instead of playing the board */
  freePlay?: boolean;
  /** online guest: replay the host's commands instead of driving the match */
  follower?: boolean;
}

/** Rows that minigame mode skips (rounds and bonus stars mean nothing there). */
const hiddenRow = (ui: SetupUi, row: number) => !!ui.freePlay && (row === setupRows(ui.count).rounds || row === setupRows(ui.count).bonus);

export function defaultSetupUi(): SetupUi {
  return {
    slots: SLOT_COLORS.map((c) => ({ control: 'cpu', device: '', difficulty: 'normal', color: c, character: 'bunny', name: defaultName(c, 'bunny') })),
    count: 4,
    rounds: 10,
    bonusStars: true,
    row: 0,
    message: 'Aperte A (Espaço / Enter / A do controle) para entrar · A no seu card troca o personagem',
  };
}

export function buildMatch(ui: SetupUi, devices: DeviceRef[], seed: number): MatchSetup {
  return {
    cfg: {
      seed,
      totalRounds: ui.rounds,
      characterDice: false,
      bonusStars: ui.bonusStars,
      players: ui.slots
        .slice(0, ui.count)
        .map((s) => ({ name: s.name, color: s.color, character: s.character, control: s.control, difficulty: s.difficulty })),
    },
    devices: devices.slice(0, ui.count),
    ...(ui.freePlay ? { freePlay: true } : {}),
  };
}

export class SetupState implements GameStateNode {
  readonly name = 'Setup';
  private devices: DeviceRef[] = Array.from({ length: MAX_SLOTS }, () => ({ kind: 'none' }) as DeviceRef);
  private v = new DirRepeat();
  private h = new DirRepeat();
  /** online guests: per-device repeat for their own card (colour / character) */
  private remoteDirs = new Map<string, { v: DirRepeat; h: DirRepeat }>();
  private armed = false;

  constructor(
    private game: Game,
    private mode: 'party' | 'minigames' = 'party',
  ) {}

  private get ui(): SetupUi {
    return store.setup.value!;
  }
  private set(patch: Partial<SetupUi>) {
    store.setup.value = { ...this.ui, ...patch };
  }
  private setSlot(i: number, patch: Partial<SetupSlot>) {
    const slots = this.ui.slots.map((s, k) => (k === i ? { ...s, ...patch } : s));
    this.set({ slots });
  }

  enter(): void {
    const g = this.game;
    store.screen.value = 'setup';
    const prev = g.lastSetup;
    store.setup.value = prev
      ? { ...prev, slots: prev.slots.map(({ peer: _p, dev: _d, ...s }) => ({ ...s, control: 'cpu' as const, device: '' })), row: 0, message: defaultSetupUi().message }
      : defaultSetupUi();
    this.set({ freePlay: this.mode === 'minigames' });
    for (let s = 0; s < MAX_SLOTS; s++) g.input.bind(s, { kind: 'none' });
    this.armed = false;
    uiActions.setupToggle = ((i: number) => this.toggle(i)) as never;
    uiActions.setupCycle = ((row: number, dir: -1 | 1) => this.adjust(row, dir)) as never;
    uiActions.setupCharacter = ((i: number, dir: -1 | 1) => this.cycleCharacter(i, dir)) as never;
    uiActions.setupStart = (() => this.start()) as never;
    uiActions.setupBack = (() => this.back()) as never;
    uiActions.setupName = ((i: number, name: string) => this.setSlot(i, { name: name.slice(0, 12), customName: true })) as never;
    uiActions.setupNameDone = ((i: number) => this.nameDone(i)) as never;
    store.setupEditName.value = -1;
    const net = g.net;
    if (net?.isHost) {
      net.accepting = () => g.state === this;
      net.onPeerLeave = (peer) => this.ui.slots.forEach((sl, i) => sl.peer === peer && this.leave(i));
      net.onSetName = (peer, i, name) => {
        const sl = this.ui.slots[i];
        if (!sl || sl.peer !== peer) return;
        const n = name.trim().slice(0, 12);
        this.setSlot(i, n ? { name: n, customName: true } : { name: defaultName(sl.color, sl.character), customName: false });
      };
      net.broadcast({ t: 'lobby' });
      this.set({ message: 'Amigos online: abram o link ou digitem o código e apertem A · ' + defaultSetupUi().message });
    }
    if (g.params.players) this.set({ count: Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(g.params.players))) });
    if (g.params.autoplay) queueMicrotask(() => this.start());
  }

  exit(): void {
    const net = this.game.net;
    if (net?.isHost) {
      net.accepting = () => false;
      net.onPeerLeave = null;
      net.onSetName = null;
    }
    delete uiActions.setupToggle;
    delete uiActions.setupCycle;
    delete uiActions.setupCharacter;
    delete uiActions.setupStart;
    delete uiActions.setupBack;
    delete uiActions.setupName;
    delete uiActions.setupNameDone;
    store.setupEditName.value = -1;
  }

  private back(): void {
    this.game.audio.play('back');
    this.game.goto(this.game.make('Title'));
  }

  /** name field lost focus: trim it; an empty name goes back to the character's name */
  private nameDone(i: number): void {
    const s = this.ui.slots[i];
    if (s) {
      const name = s.name.trim();
      if (name) this.setSlot(i, { name, customName: true });
      else this.setSlot(i, { name: defaultName(s.color, s.character), customName: false });
    }
    if (store.setupEditName.value === i) store.setupEditName.value = -1;
    // keys held while typing must not act on the menu
    this.armed = false;
  }

  private slotOf(d: DeviceRef): number {
    return this.devices.findIndex((x) => sameDevice(x, d));
  }

  private join(d: DeviceRef): void {
    const i = this.ui.slots.findIndex((s, k) => k < this.ui.count && s.control === 'cpu' && this.devices[k]!.kind === 'none');
    if (i < 0) return;
    this.devices[i] = d;
    this.game.input.bind(i, d);
    this.setSlot(i, { control: 'human', device: deviceLabel(d), ...(d.kind === 'remote' ? { peer: d.peer, dev: d.dev } : {}) });
    this.set({ message: `${deviceLabel(d)} entrou como J${i + 1}` });
    this.game.audio.play('select');
  }

  private leave(i: number): void {
    this.devices[i] = { kind: 'none' };
    this.game.input.bind(i, { kind: 'none' });
    const { peer: _p, dev: _d, ...rest } = this.ui.slots[i]!;
    this.set({ slots: this.ui.slots.map((sl, k) => (k === i ? { ...rest, control: 'cpu' as const, device: '' } : sl)) });
    this.game.audio.play('back');
  }

  /** mouse: toggle Human/CPU on a slot (humans added by mouse use the free keyboard layout) */
  private toggle(i: number): void {
    const s = this.ui.slots[i]!;
    if (s.control === 'human') return this.leave(i);
    const free = ([0, 1] as const).find((l) => !this.devices.some((d) => d.kind === 'kb' && d.layout === l));
    if (free === undefined) return;
    const d: DeviceRef = { kind: 'kb', layout: free };
    this.devices[i] = d;
    this.game.input.bind(i, d);
    this.setSlot(i, { control: 'human', device: deviceLabel(d) });
    this.game.audio.play('select');
  }

  private swapColor(i: number, dir: -1 | 1): void {
    const slots = this.ui.slots.map((s) => ({ ...s }));
    const cur = SLOT_COLORS.indexOf(slots[i]!.color);
    const n = SLOT_COLORS.length;
    const nextColor = SLOT_COLORS[(cur + dir + n) % n]! as ColorId;
    const other = slots.findIndex((s) => s.color === nextColor);
    if (other >= 0) {
      slots[other]!.color = slots[i]!.color;
      if (!slots[other]!.customName) slots[other]!.name = defaultName(slots[other]!.color, slots[other]!.character);
    }
    slots[i]!.color = nextColor;
    if (!slots[i]!.customName) slots[i]!.name = defaultName(nextColor, slots[i]!.character);
    this.set({ slots });
  }

  /** Bunny ↔ people (scripts/people). Several players may pick the same character: the colour tells them apart. */
  private cycleCharacter(i: number, dir: -1 | 1): void {
    const s = this.ui.slots[i];
    if (!s || i >= this.ui.count) return;
    const n = CHARACTER_IDS.length;
    const character = CHARACTER_IDS[(CHARACTER_IDS.indexOf(s.character) + dir + n) % n]!;
    this.setSlot(i, { character, ...(s.customName ? {} : { name: defaultName(s.color, character) }) });
    this.game.audio.play('select');
  }

  private adjust(row: number, dir: -1 | 1): void {
    const ui = this.ui;
    const R = setupRows(ui.count);
    this.game.audio.play('blip');
    if (row < ui.count) {
      const s = ui.slots[row]!;
      if (s.control === 'cpu') {
        const k = DIFFS.indexOf(s.difficulty);
        this.setSlot(row, { difficulty: DIFFS[(k + dir + 3) % 3]! });
      } else this.swapColor(row, dir);
    } else if (row === R.players) {
      const span = MAX_PLAYERS - MIN_PLAYERS + 1;
      const count = MIN_PLAYERS + ((ui.count - MIN_PLAYERS + dir + span) % span);
      // players dropped from the party leave their device
      for (let i = count; i < ui.count; i++) if (this.ui.slots[i]!.control === 'human') this.leave(i);
      this.set({ count, row: setupRows(count).players });
    } else if (row === R.rounds) {
      const k = ROUNDS.indexOf(ui.rounds);
      this.set({ rounds: ROUNDS[(k + dir + ROUNDS.length) % ROUNDS.length]! });
    } else if (row === R.bonus) this.set({ bonusStars: !ui.bonusStars });
  }

  private start(): void {
    const g = this.game;
    g.audio.unlock();
    const ui = this.ui;
    g.lastSetup = ui;
    if (g.net?.isHost && g.params.autoplay && g.net.s.guests().length < g.params.guests) {
      // tests: wait for the expected guests before starting
      setTimeout(() => g.state === this && this.start(), 200);
      return;
    }
    const seed = g.params.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]! >>> 0;
    const setup = buildMatch(ui, this.devices.slice(), seed);
    if (g.params.rounds) setup.cfg.totalRounds = g.params.rounds;
    g.goto(g.make('Board', setup));
  }

  fixedUpdate(dt: number): void {
    const g = this.game;
    const devs = g.input.deviceInputs();
    // typing a name: the keyboard belongs to the text field
    if (store.setupEditName.value >= 0) return;
    // ignore buttons held while entering the screen
    if (!this.armed) {
      this.armed = devs.every((d) => !d.input.a.down && !d.input.b.down && !d.input.c.down);
      return;
    }
    // Esc / Start: back to the title screen
    if (devs.some((d) => d.input.pause.pressed)) {
      this.back();
      return;
    }
    let mx = 0;
    let my = 0;
    for (const { device, input } of devs) {
      const slot = this.slotOf(device);
      if (device.kind === 'remote') {
        this.remoteControl(device, input, slot, dt);
        continue;
      }
      const controls = slot >= 0 || !this.devices.some((d) => d.kind !== 'none');
      if (input.a.pressed) {
        if (this.ui.row === setupRows(this.ui.count).start) {
          this.start();
          return;
        }
        if (this.ui.row === setupRows(this.ui.count).back) {
          this.back();
          return;
        }
        if (slot < 0) this.join(device);
        else if (this.ui.row < this.ui.count) this.cycleCharacter(this.ui.row, 1);
        else this.adjust(this.ui.row, 1);
        continue;
      }
      if (input.b.pressed) {
        if (slot >= 0) this.leave(slot);
        else if (!this.devices.some((d) => d.kind !== 'none')) {
          this.back();
          return;
        }
        continue;
      }
      // C: type a name (on your own card, or the selected card from a keyboard)
      if (input.c.pressed && device.kind === 'kb') {
        const target = slot >= 0 && this.ui.row >= this.ui.count ? slot : this.ui.row;
        if (target < this.ui.count) {
          store.setupEditName.value = target;
          g.audio.play('select');
          return;
        }
      }
      if (controls) {
        if (Math.abs(input.move.x) > Math.abs(mx)) mx = input.move.x;
        if (Math.abs(input.move.y) > Math.abs(my)) my = input.move.y;
      }
    }
    const dv = -this.v.step(my, dt);
    const dh = this.h.step(mx, dt);
    const R = setupRows(this.ui.count);
    if (dv) {
      let row = (this.ui.row + dv + R.total) % R.total;
      while (hiddenRow(this.ui, row)) row = (row + dv + R.total) % R.total;
      this.set({ row });
      g.audio.play('blip');
    } else if (dh && this.ui.row < R.start) this.adjust(this.ui.row, dh as -1 | 1);
    else if (dh && (this.ui.row === R.start || this.ui.row === R.back)) {
      this.set({ row: this.ui.row === R.start ? R.back : R.start });
      g.audio.play('blip');
    }
  }

  /**
   * An online guest's device: A joins (or changes the character), B leaves, up/down change the
   * character and left/right the colour of their own card. The shared cursor, rounds and Start
   * stay with the host.
   */
  private remoteControl(device: Extract<DeviceRef, { kind: 'remote' }>, input: Readonly<PlayerInput>, slot: number, dt: number): void {
    const key = `${device.peer}|${device.dev}`;
    let rep = this.remoteDirs.get(key);
    if (!rep) this.remoteDirs.set(key, (rep = { v: new DirRepeat(), h: new DirRepeat() }));
    if (input.a.pressed) {
      if (slot < 0) this.join(device);
      else this.cycleCharacter(slot, 1);
      return;
    }
    if (slot < 0) return;
    if (input.b.pressed) {
      this.leave(slot);
      return;
    }
    const dv = -rep.v.step(input.move.y, dt);
    const dh = rep.h.step(input.move.x, dt);
    if (dv) this.cycleCharacter(slot, dv as -1 | 1);
    else if (dh) {
      this.swapColor(slot, dh as -1 | 1);
      this.game.audio.play('blip');
    }
  }

  frameUpdate(): void {}
}
