/**
 * MinigameSelect → MinigameIntro → MinigamePlay → MinigameResult (TDD §15.1).
 * Character views are re-parented into the minigame scene and handed back afterwards.
 */
import * as THREE from 'three';
import type { Game, GameStateNode } from '../Game';
import { MAX_SLOTS } from '../InputManager';
import { PLAYER_LOOKS } from '../../config/palette';
import type { BoardSession } from './BoardPlayState';
import type { MinigameFormat, MinigameResult } from '../../board/types';
import { chooseMinigame } from '../../board/BoardRules';
import { payoutDeltas, pickFresh } from '../../board/Scoring';
import { MINIGAMES, getMinigame, minigamesFor } from '../../minigames/registry';
import type { MinigameDef, MinigameInstance, MinigamePlayer, CpuView } from '../../minigames/Minigame';
import { CpuDriver, ViewHistory } from '../../minigames/kit/CpuDriver';
import { DEFAULT_SIM_POOL, skillSimulate, type SimPlayer } from '../../sim/headless';
import { store, type MinigameUi } from '../../ui/store';
import { createLightRig, skyTexture } from '../stage';
import { Tweens, Ease } from '../tween';
import { cosmetic, type Rng } from '../rng';
import { STEP } from '../Loop';

export interface MinigameArgs {
  session: BoardSession;
  format: MinigameFormat;
  teams: [number[], number[]];
  wager: number;
  back: GameStateNode;
  resolve: (r: MinigameResult) => void;
}

const TITLES: Record<string, string> = {
  'block-bop': 'Bloco Bate-Bate',
  'bounce-brawl': 'Briga Saltitante',
  'bridge-builders': 'Construtores de Ponte',
  'cannon-crossfire': 'Fogo Cruzado',
  'coin-shower': 'Chuva de Moedas',
  'crab-stampede': 'Estouro de Caranguejos',
  'digit-recall': 'Memória de Números',
  'key-keeper': 'Guardião da Chave',
  'saw-hop': 'Pula-Serra',
  'spike-floor-frenzy': 'Chão de Espinhos',
  'tile-drop': 'Chão Desabando',
};

/** One-shot debug override (F2 `mg <id> <format>`). */
export const minigameOverride: { id: string | null } = { id: null };

type Phase = MinigameUi['phase'];

export class MinigameState implements GameStateNode {
  name = 'MinigameSelect';
  readonly pausable = true;
  private phase: Phase = 'select';
  private scene = new THREE.Scene();
  private rig: ReturnType<typeof createLightRig> | null = null;
  private camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 300);
  private tweens = new Tweens();
  private def: MinigameDef | undefined;
  private id = '';
  private inst: (MinigameInstance & { cpuView(): CpuView }) | null = null;
  private history = new ViewHistory<CpuView>(28);
  private drivers: CpuDriver<CpuView>[] = [];
  private rng!: Rng;
  private practice = false;
  private ticks = 0;
  private result: MinigameResult | null = null;
  private resultTicks = 0;
  private shakeAmp = 0;
  private camBase = new THREE.Vector3();
  private lastScores = '';
  private lastTimer = -2;
  private readyAt = 0;
  private disposed = false;

  constructor(
    private game: Game,
    private args: MinigameArgs,
  ) {}

  private get s(): BoardSession {
    return this.args.session;
  }

  private ui(patch: Partial<MinigameUi>): void {
    store.minigame.value = { ...store.minigame.value!, ...patch };
  }

  private setPhase(p: Phase, name: string): void {
    this.phase = p;
    this.name = name;
    store.stateName.value = name;
    this.ui({ phase: p });
  }

  private participants(): number[] {
    return this.args.format === 'duel' ? [...this.args.teams[0], ...this.args.teams[1]] : this.s.state.players.map((p) => p.slot);
  }

  enter(): void {
    const g = this.game;
    store.screen.value = 'minigame';
    g.prompts.clear();
    const st = this.s.state;
    const { format } = this.args;
    // pick the game (rules rng; duel picks use a minigame stream so the board stream is untouched)
    const registryCovers = minigamesFor(format).length > 0;
    const pool = registryCovers ? MINIGAMES : DEFAULT_SIM_POOL;
    const forced = minigameOverride.id ?? g.params.forceMinigame;
    minigameOverride.id = null;
    if (forced && pool.some((d) => d.id === forced && d.formats.includes(format))) this.id = forced;
    else if (format === 'duel') {
      // same no-repeat cycle as round minigames, on a minigame stream so the board stream is untouched
      const eligible = pool.filter((d) => d.formats.includes('duel')).map((d) => d.id);
      this.id = eligible.length ? pickFresh(st, eligible, this.s.streams.minigame(st.round * 100, 'duel-pick')) : 'bounce-brawl';
    } else this.id = chooseMinigame(this.s.g, st, pool, format);
    this.def = getMinigame(this.id);
    this.rng = format === 'duel' ? this.s.streams.minigame(st.round * 100 + this.args.teams[0][0]!, 'duel') : this.s.streams.minigame(st.round, this.id);
    const names = pool.filter((d) => d.formats.includes(format)).map((d) => getMinigame(d.id)?.title ?? TITLES[d.id] ?? d.id);
    const title = this.def?.title ?? TITLES[this.id] ?? this.id;
    store.minigame.value = {
      phase: 'select',
      title,
      format,
      instructions: this.def?.instructions ?? '',
      controls: this.def?.controls ?? {},
      teams: this.args.teams,
      ready: st.players.map((p) => p.control === 'cpu' || !this.participants().includes(p.slot)),
      practice: st.players.map(() => false),
      rouletteNames: names,
      rouletteIndex: 0,
      countdown: '',
      timer: -1,
      scores: [],
      result: null,
      loading: 0,
      keyHelp: this.participants()
        .filter((slot) => st.players[slot]!.control === 'human')
        .map((slot) => {
          const device = g.input.device(slot);
          return { slot, device, both: device.kind === 'kb' && device.layout === 0 && !g.input.isLayoutBound(1) };
        }),
    };
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog('#e9f4ff', 60, 140);
    this.rig = createLightRig(this.scene, 16, 2048);
    g.sm.set(this.s.bs.scene, this.s.bs.cam.camera);
    g.audio.playMusic('minigame');
    void this.roulette(names, title);
  }

  private async roulette(names: string[], title: string): Promise<void> {
    const g = this.game;
    const fast = g.params.fast;
    const target = Math.max(0, names.indexOf(title));
    const spins = names.length * 3 + target;
    let last = -1;
    await this.tweens.run(
      fast ? 0.4 : 2.4,
      (k) => {
        const i = Math.floor(k * spins);
        if (i !== last) {
          last = i;
          this.ui({ rouletteIndex: i % names.length });
          g.audio.play('tick');
        }
      },
      Ease.outCubic,
    );
    this.ui({ rouletteIndex: target });
    g.audio.play('select');
    await this.tweens.wait(fast ? 0.2 : 1.0);
    if (this.disposed) return;
    if (!this.def) {
      // no playable module for this id yet: headless result (M4 stub)
      const sim: SimPlayer[] = this.participants().map((slot) => {
        const p = this.s.state.players[slot]!;
        return { slot, difficulty: p.difficulty, human: p.control === 'human' };
      });
      this.showResult(skillSimulate(sim, this.args.format, this.rng, this.args.teams));
      return;
    }
    this.setPhase('intro', 'MinigameIntro');
    this.ui({ loading: 0 });
    await g.reg.preload(this.def.assets, (p) => this.ui({ loading: p }));
    if (this.disposed) return;
    this.build(false);
    await g.renderer.compileAsync(this.scene, this.camera);
    g.sm.set(this.scene, this.camera);
    this.readyAt = this.ticks + 20;
    if (this.allReady()) this.ui({ ready: store.minigame.value!.ready.map(() => true) });
  }

  private allReady(): boolean {
    return store.minigame.value!.ready.every(Boolean) || this.game.params.autoplay;
  }

  private build(practice: boolean): void {
    const g = this.game;
    this.teardownInstance();
    this.practice = practice;
    const slots = this.participants();
    const fmt = this.args.format;
    const players: MinigamePlayer[] = slots.map((slot) => {
      const p = this.s.state.players[slot]!;
      const view = this.s.bs.characters[slot]!;
      this.scene.add(view.root);
      view.root.visible = true;
      view.root.scale.setScalar(1);
      view.root.rotation.set(0, 0, 0);
      view.squash = 1;
      void view.play('idle');
      const team: 0 | 1 | null = fmt === 'ffa' ? null : this.args.teams[0].includes(slot) ? 0 : 1;
      return { slot, team, view, cpu: p.control === 'cpu', difficulty: p.difficulty, input: () => g.input.get(slot) };
    });
    const rng = practice ? this.rng.fork('practice') : this.rng;
    const def = this.def!;
    this.inst = def.create({
      scene: this.scene,
      camera: this.camera,
      players,
      assets: g.reg,
      rng,
      audio: g.audio,
      format: fmt,
      teams: this.args.teams,
      practice,
      setScores: (scores) => {
        const k = JSON.stringify(scores);
        if (k !== this.lastScores) {
          this.lastScores = k;
          this.ui({ scores });
        }
      },
      setTimer: (sec) => {
        const v = sec < 0 ? -1 : Math.ceil(sec);
        if (v !== this.lastTimer) {
          this.lastTimer = v;
          this.ui({ timer: v });
        }
      },
      shake: (a) => {
        if (store.options.value.shake) this.shakeAmp = Math.max(this.shakeAmp, a);
      },
    });
    this.history.clear();
    this.drivers = players
      .filter((p) => p.cpu)
      .map((p) => new CpuDriver<CpuView>(p.slot, p.difficulty, rng.fork(`cpu:${p.slot}`), def.cpuPolicy));
    for (let s = 0; s < MAX_SLOTS; s++) g.input.setCpu(s, null);
    for (const d of this.drivers) g.input.setCpu(d.slot, () => d.out);
    this.camBase.copy(this.camera.position);
    this.inst.render(0, 1);
  }

  /** Arrow + name over every human's character (and edge arrows towards the others when the game asks). */
  private showMarkers(on: boolean): void {
    const g = this.game;
    if (!on || !this.def) {
      g.prompts.setMarkers([]);
      return;
    }
    const st = this.s.state;
    const entries = this.participants()
      .map((slot) => {
        const p = st.players[slot]!;
        const you = p.control === 'human';
        if (!you && !this.def!.edgeArrows) return null;
        const inst = this.inst;
        const hint = inst?.markerHint ? () => inst.markerHint!(slot) : undefined;
        return { target: this.s.bs.characters[slot]!.root, text: p.name, color: PLAYER_LOOKS[p.color].ui, you, ...(hint ? { hint } : {}) };
      })
      .filter((e): e is NonNullable<typeof e> => !!e);
    g.prompts.setMarkers(entries);
  }

  private teardownInstance(): void {
    if (this.inst) {
      this.inst.dispose();
      this.inst = null;
    }
    for (let s = 0; s < MAX_SLOTS; s++) this.game.input.setCpu(s, null);
    this.drivers = [];
    this.lastScores = '';
    this.lastTimer = -2;
    this.ui({ scores: [], timer: -1 });
  }

  private async countdown(): Promise<void> {
    const g = this.game;
    this.setPhase('countdown', 'MinigamePlay');
    this.showMarkers(true);
    for (const t of ['3', '2', '1']) {
      this.ui({ countdown: t });
      g.audio.play('count');
      await this.tweens.wait(g.params.fast ? 0.15 : 0.7);
      if (this.disposed) return;
    }
    this.ui({ countdown: 'JÁ!' });
    g.audio.play('go');
    this.inst!.start();
    this.setPhase('play', 'MinigamePlay');
    g.loop.speed = g.params.fast ? 4 : 1;
    void this.tweens.wait(0.6).then(() => {
      if (store.minigame.value?.countdown === 'JÁ!') this.ui({ countdown: '' });
    });
  }

  private async finish(): Promise<void> {
    const g = this.game;
    g.loop.speed = 1;
    const result = this.inst!.getResult();
    if (this.practice) {
      this.ui({ countdown: 'Fim do treino' });
      await this.tweens.wait(1.2);
      this.ui({ countdown: '' });
      this.showMarkers(false);
      this.build(false);
      this.setPhase('intro', 'MinigameIntro');
      const st = this.s.state;
      this.ui({ practice: st.players.map(() => false), ready: st.players.map((p) => p.control === 'cpu' || !this.participants().includes(p.slot)) });
      return;
    }
    this.setPhase('finish', 'MinigamePlay');
    this.ui({ countdown: 'FIM!' });
    g.audio.play('finish');
    await this.tweens.wait(g.params.fast ? 0.3 : 1.5);
    this.ui({ countdown: '' });
    this.showResult(result);
  }

  private showResult(result: MinigameResult): void {
    const g = this.game;
    this.result = result;
    this.showMarkers(false);
    const deltas = payoutDeltas(this.s.state, this.args.format, result, this.args.wager);
    this.setPhase('result', 'MinigameResult');
    this.ui({ result: { placements: result.placements, winners: result.winners, deltas } });
    // board sidebar: the last two games played
    store.recentGames.value = [{ title: store.minigame.value!.title, winners: result.winners.slice(), format: this.args.format }, ...store.recentGames.value].slice(0, 2);
    const humanWon = result.winners.some((w) => this.s.state.players[w]!.control === 'human');
    g.audio.play(humanWon || result.winners.length ? 'win' : 'lose');
    for (const p of this.participants()) {
      const v = this.s.bs.characters[p]!;
      if (v.root.parent === this.scene) void v.play(result.winners.includes(p) ? 'happy' : 'sad');
    }
    this.resultTicks = 0;
  }

  private done(): void {
    if (this.disposed) return;
    const g = this.game;
    const r = this.result!;
    const back = this.args.back;
    const resolve = this.args.resolve;
    g.goto(back);
    resolve(r);
  }

  exit(): void {
    this.disposed = true;
    this.game.prompts.setMarkers([]);
    this.game.loop.speed = 1;
    this.teardownInstance();
    this.tweens.drop();
    this.rig?.dispose();
    this.scene.clear();
    store.minigame.value = null;
  }

  onPause(p: boolean): void {
    if (this.inst) this.s.bs.characters.forEach((c) => (c.paused = p));
  }

  // ------------------------------------------------------------------ loop

  preSample(): void {
    if (this.phase === 'play' && this.inst) {
      this.history.push(structuredClone(this.inst.cpuView()));
      for (const d of this.drivers) d.step(this.history);
    }
  }

  fixedUpdate(dt: number): void {
    const g = this.game;
    this.ticks++;
    const ui = store.minigame.value;
    if (!ui) return;
    if (this.phase === 'intro' && this.inst && this.ticks > this.readyAt) {
      // humans: A = ready, B = practice
      const st = this.s.state;
      let ready = ui.ready;
      for (const slot of this.participants()) {
        if (st.players[slot]!.control !== 'human') continue;
        const inp = g.input.get(slot);
        if (inp.a.pressed && !ready[slot]) {
          ready = ready.map((r, i) => (i === slot ? true : r));
          g.audio.play('select');
        } else if (inp.b.pressed) {
          if (ready[slot]) {
            ready = ready.map((r, i) => (i === slot ? false : r));
            g.audio.play('back');
          } else {
            g.audio.play('select');
            this.ui({ practice: ui.practice.map((p, i) => (i === slot ? true : p)) });
            this.build(true);
            this.inst!.start();
            this.setPhase('play', 'MinigamePractice');
            this.showMarkers(true);
            this.ui({ countdown: 'Treino!' });
            void this.tweens.wait(1).then(() => this.ui({ countdown: '' }));
            this.practiceTicks = 0;
            return;
          }
        }
      }
      if (ready !== ui.ready) this.ui({ ready });
      if (this.allReady()) {
        this.phase = 'countdown';
        void this.countdown();
      }
      return;
    }
    if (this.phase === 'play' && this.inst) {
      this.inst.update(dt);
      if (this.practice) {
        this.practiceTicks++;
        const quit = this.participants().some((s) => this.s.state.players[s]!.control === 'human' && g.input.get(s).b.pressed);
        if (this.practiceTicks > 20 / STEP || quit || this.inst.isFinished()) {
          this.phase = 'finish';
          void this.finish();
        }
        return;
      }
      if (this.inst.isFinished()) {
        this.phase = 'finish';
        void this.finish();
      }
      return;
    }
    if (this.phase === 'result') {
      this.resultTicks++;
      const humans = this.s.state.players.filter((p) => p.control === 'human').map((p) => p.slot);
      const pressed = humans.some((h) => g.input.get(h).a.pressed);
      const auto = humans.length === 0 || g.params.autoplay ? (g.params.fast ? 30 : 150) : 60 * 15;
      if ((pressed && this.resultTicks > 30) || this.resultTicks > auto) this.done();
    }
  }
  private practiceTicks = 0;

  frameUpdate(dt: number, alpha: number): void {
    this.tweens.update(dt);
    if (this.inst) {
      this.camera.position.copy(this.camBase);
      this.inst.render(dt, alpha);
      this.camBase.copy(this.camera.position);
      if (this.shakeAmp > 0.001) {
        this.camera.position.x += (cosmetic.next() - 0.5) * this.shakeAmp;
        this.camera.position.y += (cosmetic.next() - 0.5) * this.shakeAmp;
        this.shakeAmp *= Math.exp(-8 * dt);
      }
    } else {
      // select phase: the board keeps animating behind the roulette
      this.s.bs.update(dt);
    }
    if (this.phase === 'result' && !this.inst) this.s.bs.update(0);
  }
}
