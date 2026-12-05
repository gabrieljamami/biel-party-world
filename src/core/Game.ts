/**
 * Game flow (TDD §5.2): owns the current state, routes input, pause, options and the shared services.
 * States live in core/states/. Transitions only through goto().
 */
import * as THREE from 'three';
import type { AssetRegistry } from '../assets/AssetRegistry';
import type { Baked } from '../assets/bake';
import type { AudioBus } from './AudioBus';
import { KB_ACTIONS, KB_LAYOUTS, keyName, resetKeys, setKey, type InputManager, type KbAction } from './InputManager';

const ACTION_NAMES: Record<KbAction, string> = {
  up: 'Cima',
  down: 'Baixo',
  left: 'Esquerda',
  right: 'Direita',
  a: 'Botão A (confirmar / pular)',
  b: 'Botão B (voltar / ação)',
  c: 'Botão C (agarrar)',
  pause: 'Pausar',
};
import type { Loop } from './Loop';
import { MenuNav } from './MenuNav';
import { SceneManager } from './SceneManager';
import type { PlayerInput } from './input-types';
import { WorldPrompts } from '../ui/world/WorldPrompt';
import { store, openMenu, closeMenu, type Options, type SetupState } from '../ui/store';
import { load, save } from './storage';
import { setPerformanceMode } from './stage';

export interface GameStateNode {
  readonly name: string;
  enter(): void;
  exit(): void;
  /** before input.sample(): CPU drivers observe the logic state */
  preSample?(tick: number): void;
  fixedUpdate(dt: number, tick: number): void;
  frameUpdate(dt: number, alpha: number): void;
  /** may the pause overlay open now? */
  pausable?: boolean;
  onPause?(paused: boolean): void;
}

export interface GameParams {
  seed: number | null;
  autoplay: boolean;
  fast: boolean;
  debug: boolean;
  forceMinigame: string | null;
  rounds: number | null;
  /** debug: loop one minigame (?mgtest=id&format=ffa|1v3|2v2|duel) */
  mgtest: string | null;
  mgFormat: string;
  /** debug: number of players (4–8) for autoplay / mgtest */
  players: number | null;
}

export function readParams(search = location.search): GameParams {
  const q = new URLSearchParams(search);
  const num = (k: string) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : null);
  return {
    seed: num('seed'),
    autoplay: q.get('autoplay') === '1',
    fast: q.get('fast') === '1',
    debug: q.get('debug') === '1' || import.meta.env.DEV,
    forceMinigame: q.get('mg'),
    rounds: num('rounds'),
    mgtest: q.get('mgtest'),
    mgFormat: q.get('format') ?? 'ffa',
    players: num('players'),
  };
}

export class Game {
  state: GameStateNode | null = null;
  readonly sm = new SceneManager();
  readonly nav: MenuNav;
  readonly prompts: WorldPrompts;
  /** presentation time multiplier (fast-forward) */
  timeScale = 1;
  lastSetup: SetupState | null = null;
  private pauseReturnMenu: (() => void) | null = null;
  private factories: Record<string, (...args: never[]) => GameStateNode> = {};

  constructor(
    readonly renderer: THREE.WebGLRenderer,
    readonly input: InputManager,
    readonly audio: AudioBus,
    readonly reg: AssetRegistry,
    readonly loop: Loop,
    readonly params: GameParams,
    readonly ui: HTMLElement,
    public baked: Baked | null = null,
  ) {
    this.nav = new MenuNav(audio);
    this.prompts = new WorldPrompts(ui);
    store.options.value = load<Options>('options', store.options.value);
    this.applyOptions();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state?.pausable && this.state.name.startsWith('Minigame')) this.setPaused(true);
    });
  }

  /** Register state constructors (avoids circular imports between states). */
  register<K extends string>(name: K, make: (...args: never[]) => GameStateNode): void {
    this.factories[name] = make;
  }

  make<T extends unknown[]>(name: string, ...args: T): GameStateNode {
    const f = this.factories[name] as unknown as ((...a: T) => GameStateNode) | undefined;
    if (!f) throw new Error(`Unknown state ${name}`);
    return f(...args);
  }

  goto(next: GameStateNode): void {
    const prev = this.state;
    prev?.exit();
    closeMenu();
    this.state = next;
    store.stateName.value = next.name;
    next.enter();
  }

  applyOptions(): void {
    const o = store.options.value;
    this.audio.setVolumes({ master: o.master, music: o.music, sfx: o.sfx });
    setPerformanceMode(o.performance);
    this.renderer.setPixelRatio(o.performance ? 1 : Math.min(window.devicePixelRatio, 2));
    save('options', o);
  }

  setOption<K extends keyof Options>(k: K, v: Options[K]): void {
    store.options.value = { ...store.options.value, [k]: v };
    this.applyOptions();
  }

  /** Inputs that may drive the current menu. */
  menuInputs(): Readonly<PlayerInput>[] {
    const m = store.menu.value;
    if (m && m.slot >= 0) return [this.input.get(m.slot)];
    return this.input.deviceInputs().map((d) => d.input);
  }

  private pauseRequested(): boolean {
    for (const d of this.input.deviceInputs()) if (d.input.pause.pressed) return true;
    return false;
  }

  setPaused(p: boolean): void {
    if (store.paused.value === p) return;
    store.paused.value = p;
    this.loop.paused = p;
    this.state?.onPause?.(p);
    if (p) {
      const prevMenu = store.menu.value;
      this.pauseReturnMenu = prevMenu ? () => (store.menu.value = { ...prevMenu, id: prevMenu.id + 100000 }) : null;
      this.openPauseMenu();
    } else {
      closeMenu();
      store.optionsOpen.value = false;
      const back = this.pauseReturnMenu;
      this.pauseReturnMenu = null;
      back?.();
    }
  }

  private openPauseMenu(): void {
    openMenu({
      slot: -1,
      title: 'Pausado',
      options: [
        { label: 'Continuar', value: 'resume' },
        { label: 'Controles', value: 'controls' },
        { label: 'Opções', value: 'options' },
        { label: 'Sair para a tela inicial', value: 'quit' },
      ],
      canCancel: true,
      onCancel: () => this.setPaused(false),
      onPick: (i) => {
        if (i === 0) this.setPaused(false);
        else if (i === 1) this.openControls(() => this.openPauseMenu());
        else if (i === 2) this.openOptions(() => this.openPauseMenu());
        else {
          this.pauseReturnMenu = null;
          this.setPaused(false);
          this.goto(this.make('Title'));
        }
      },
    });
  }

  /**
   * Key rebinding for the two keyboard players (title screen and pause menu). Left/right on the
   * first row switches keyboard; picking an action waits for the next key press.
   */
  openControls(back: () => void, layout: 0 | 1 = 0, selected = 1): void {
    store.optionsOpen.value = true;
    const n = KB_ACTIONS.length;
    const reopen = (l: 0 | 1, sel: number) => this.openControls(back, l, sel);
    const close = () => {
      store.optionsOpen.value = false;
      back();
    };
    openMenu({
      slot: -1,
      title: 'Controles',
      text: 'Escolha uma ação e aperte a nova tecla. Controles de videogame: A, B, X/Y e Start.',
      options: [
        { label: 'Teclado', value: layout === 0 ? '1º jogador do teclado' : '2º jogador do teclado' },
        ...KB_ACTIONS.map((k) => ({ label: ACTION_NAMES[k], value: '', keycap: KB_LAYOUTS[layout][k].map(keyName).join(' / ') || '—' })),
        { label: 'Restaurar padrão', value: '' },
        { label: 'Voltar', value: '' },
      ],
      selected,
      style: 'list',
      canCancel: true,
      adjustable: (i) => i === 0,
      onAdjust: (i) => {
        if (i === 0) reopen(layout === 0 ? 1 : 0, 0);
      },
      onCancel: close,
      onPick: (i) => {
        if (i === 0) reopen(layout === 0 ? 1 : 0, 0);
        else if (i <= n) this.captureKeyFor(layout, KB_ACTIONS[i - 1]!, () => reopen(layout, i));
        else if (i === n + 1) {
          resetKeys();
          store.keysVersion.value++;
          reopen(layout, i);
        } else close();
      },
    });
  }

  private captureKeyFor(layout: 0 | 1, action: KbAction, done: () => void): void {
    openMenu({
      slot: -1,
      title: 'Controles',
      text: `Aperte a nova tecla para “${ACTION_NAMES[action]}” (${layout + 1}º jogador do teclado).${action === 'pause' ? '' : ' Esc cancela.'}`,
      options: [{ label: 'Cancelar', value: '' }],
      onPick: () => {
        this.input.captureKey(null);
        done();
      },
    });
    this.input.captureKey((code) => {
      if (code !== 'Escape' || action === 'pause') {
        setKey(layout, action, code);
        store.keysVersion.value++;
        this.audio.play('select');
      } else this.audio.play('back');
      done();
    });
  }

  /** Options panel as an adjustable menu (PRD §8). */
  openOptions(back: () => void): void {
    store.optionsOpen.value = true;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const rows = () => {
      const o = store.options.value;
      return [
        { label: 'Volume geral', value: pct(o.master) },
        { label: 'Volume da música', value: pct(o.music) },
        { label: 'Efeitos sonoros', value: pct(o.sfx) },
        { label: 'Tremor de câmera', value: o.shake ? 'Sim' : 'Não' },
        { label: 'Velocidade do texto', value: o.textSpeed === 'fast' ? 'Rápida' : 'Normal' },
        { label: 'Acelerar turnos da CPU', value: o.fastForward ? 'Sim' : 'Não' },
        { label: 'Modo desempenho', value: o.performance ? 'Sim' : 'Não' },
        { label: 'Voltar', value: '' },
      ];
    };
    const adjust = (i: number, dir: -1 | 1) => {
      const o = store.options.value;
      const vol = (v: number) => Math.round(Math.min(1, Math.max(0, v + dir * 0.1)) * 10) / 10;
      if (i === 0) this.setOption('master', vol(o.master));
      if (i === 1) this.setOption('music', vol(o.music));
      if (i === 2) this.setOption('sfx', vol(o.sfx));
      if (i === 3) this.setOption('shake', !o.shake);
      if (i === 4) this.setOption('textSpeed', o.textSpeed === 'fast' ? 'normal' : 'fast');
      if (i === 5) this.setOption('fastForward', !o.fastForward);
      if (i === 6) this.setOption('performance', !o.performance);
      const m = store.menu.value;
      if (m) store.menu.value = { ...m, options: rows() };
    };
    openMenu({
      slot: -1,
      title: 'Opções',
      text: 'Dois jogadores no mesmo teclado podem ter teclas que não respondem juntas em alguns teclados; recomendamos controles.',
      options: rows(),
      style: 'list',
      canCancel: true,
      onAdjust: (i, d) => {
        if (i < 7) adjust(i, d);
      },
      onCancel: () => {
        store.optionsOpen.value = false;
        back();
      },
      onPick: (i) => {
        if (i === 7) {
          store.optionsOpen.value = false;
          back();
        } else {
          adjust(i, 1);
          const m = store.menu.value;
          // keep the menu open on the same row
          if (!m) openOptionsAgain(i);
        }
      },
    });
    const openOptionsAgain = (sel: number) => {
      this.openOptions(back);
      const m = store.menu.value;
      if (m) store.menu.value = { ...m, selected: sel };
    };
  }

  // ------------------------------------------------------------------ loop hooks

  fixedUpdate(dt: number, tick: number): void {
    this.state?.preSample?.(tick);
    this.input.sample(tick);
    if (this.state?.pausable && this.pauseRequested()) {
      this.setPaused(true);
      return;
    }
    this.nav.update(this.menuInputs(), dt);
    this.state?.fixedUpdate(dt, tick);
  }

  frameUpdate(dt: number, alpha: number): void {
    if (this.loop.paused) {
      // the fixed loop is frozen: keep menus responsive
      this.input.sample(-1);
      if (this.pauseRequested() && !store.optionsOpen.value) {
        this.setPaused(false);
        return;
      }
      this.nav.update(this.menuInputs(), 1 / 60);
    }
    const sdt = dt * this.timeScale;
    this.state?.frameUpdate(sdt, alpha);
    this.prompts.camera = this.sm.camera;
    this.prompts.update(sdt);
  }

  render(): void {
    this.renderer.render(this.sm.scene, this.sm.camera);
  }
}
