/**
 * BoardIntro → TurnOrder → BoardTurn ⟲ → (minigame) → RoundEnd … (TDD §5.2, §12.1).
 * One async "driver" asks the active slot's controller (human UI or BoardAI) for a command,
 * applies it to the rules and awaits the Director's presentation of the resulting events.
 */
import * as THREE from 'three';
import type { Game, GameStateNode } from '../Game';
import { MAX_SLOTS } from '../InputManager';
import type { MatchSetup } from './SetupState';
import { buildGraph, type BoardGraph } from '../../board/Pathing';
import { createMatch } from '../../board/BoardState';
import { apply, legalCommands } from '../../board/BoardRules';
import type { BoardDef, BoardState, Command, Decision, GameEvent, MinigameFormat, MinigameResult } from '../../board/types';
import { decide } from '../../players/ai/BoardAI';
import { createStreams, type RngStreams } from '../rng';
import { BoardScene } from '../../board-view/BoardScene';
import { Director } from '../../board-view/Director';
import { store, openMenu, closeMenu, type HudPlayer, type MenuOption } from '../../ui/store';
import { BALANCE, ITEM_NAMES, ITEM_DESCRIPTIONS, type ItemId } from '../../config/balance';
import { PLAYER_LOOKS } from '../../config/palette';
import { portraitKey } from '../../assets/bake';
import boardJson from '../../boards/sunny-isles.json';
import { minigameOverride } from './MinigameState';

export const BOARD_DEF = boardJson as unknown as BoardDef;

export class BoardSession {
  readonly g: BoardGraph;
  readonly state: BoardState;
  readonly bs: BoardScene;
  readonly director: Director;
  readonly streams: RngStreams;
  readonly names: string[];
  disposed = false;

  constructor(
    readonly game: Game,
    readonly setup: MatchSetup,
  ) {
    this.g = buildGraph(BOARD_DEF);
    this.state = createMatch(this.g, setup.cfg);
    this.streams = createStreams(setup.cfg.seed);
    this.names = this.state.players.map((p) => p.name);
    this.bs = new BoardScene(game.reg, BOARD_DEF, setup.cfg.players.map((p) => ({ color: p.color, character: p.character ?? 'bunny' })));
    this.bs.cam.shakeEnabled = store.options.value.shake;
    this.director = new Director(this.bs, game.prompts, game.audio, { names: this.names, sync: () => this.syncHud() });
  }

  isCpu(slot: number): boolean {
    return this.state.players[slot]!.control === 'cpu';
  }

  syncHud(): void {
    const s = this.state;
    const cur = 'slot' in s.phase ? s.phase.slot : -1;
    const baked = this.game.baked;
    store.hud.value = s.players.map<HudPlayer>((p) => ({
      slot: p.slot,
      name: p.name,
      color: p.color,
      character: this.setup.cfg.players[p.slot]?.character ?? 'bunny',
      portrait: baked?.portraits[portraitKey(this.setup.cfg.players[p.slot]?.character ?? 'bunny', p.color)] ?? '',
      coins: p.coins,
      stars: p.stars,
      items: p.items.slice(),
      active: p.slot === cur,
      rank: 1 + s.players.filter((q) => q.stars > p.stars || (q.stars === p.stars && q.coins > p.coins)).length,
      cpu: p.control === 'cpu',
      mark: p.colorMark,
    }));
    store.round.value = { round: s.round, total: s.totalRounds };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bs.tweens.drop();
    this.bs.dispose();
  }
}

type Waiter = { slot: number; resolve: () => void } | null;

export class BoardPlayState implements GameStateNode {
  name = 'BoardIntro';
  readonly pausable = true;
  session: BoardSession | null = null;
  /** keep the session alive across exit() (minigame / results) */
  private suspend = false;
  private waitA: Waiter = null;
  private mapMode: { slot: number; resolve: () => void } | null = null;
  private started = false;
  private lastEvents: GameEvent[] = [];

  constructor(
    private game: Game,
    private setup: MatchSetup,
  ) {}

  enter(): void {
    const g = this.game;
    store.screen.value = 'board';
    if (!this.session) {
      this.session = new BoardSession(g, this.setup);
      store.recentGames.value = [];
      const s = this.session;
      // input: humans on their devices, CPUs silent (board AI decides commands directly)
      s.state.players.forEach((p, i) => g.input.bind(i, p.control === 'human' ? (this.setup.devices[i] ?? { kind: 'none' }) : { kind: 'none' }));
      for (let i = 0; i < MAX_SLOTS; i++) g.input.setCpu(i, null);
    }
    this.suspend = false;
    const s = this.session;
    s.bs.characters.forEach((v) => {
      s.bs.scene.add(v.root);
      v.root.scale.setScalar(1);
      v.root.visible = true;
      v.squash = 1;
      void v.play('idle');
    });
    s.bs.snapAll();
    g.sm.set(s.bs.scene, s.bs.cam.camera);
    g.prompts.clear();
    g.prompts.setTags(s.state.players.map((p) => ({ target: s.bs.characters[p.slot]!.root, text: `J${p.slot + 1}`, color: PLAYER_LOOKS[p.color].ui })));
    s.syncHud();
    g.audio.playMusic('board');
    if (!this.started) {
      this.started = true;
      void this.run().catch((e) => {
        console.error(e);
        throw e;
      });
    }
  }

  exit(): void {
    this.game.prompts.clear();
    closeMenu();
    store.mapMode.value = false;
    if (!this.suspend) this.session?.dispose();
  }

  // ------------------------------------------------------------------ driver

  private get s(): BoardSession {
    return this.session!;
  }

  private fastFor(slot: number | null): boolean {
    const g = this.game;
    if (g.params.fast) return true;
    return store.options.value.fastForward && slot !== null && this.s.isCpu(slot);
  }

  private async present(ev: GameEvent[]): Promise<void> {
    const s = this.s;
    const ph = s.state.phase;
    s.director.fast = this.fastFor('slot' in ph ? ph.slot : null) || this.game.params.fast;
    this.lastEvents = ev;
    await s.director.enqueue(ev, s.state);
  }

  private do(cmd: Command): Promise<void> {
    return this.present(apply(this.s.g, this.s.state, cmd));
  }

  private async run(): Promise<void> {
    const s = this.s;
    const g = this.game;
    await s.bs.compile(g.renderer);
    s.bs.setStarSpace(s.state.starSpace);
    s.bs.setPiles(s.state.coinPiles);
    if (g.params.mgtest) {
      const f = g.params.mgFormat as MinigameFormat;
      const all = s.state.players.map((p) => p.slot);
      const n = all.length;
      // few-vs-many: 1 of 4, 2 of 5–6, 3 of 7–8 (same split as the board's marks give most often)
      const few = n <= 4 ? 1 : n <= 6 ? 2 : 3;
      const teams: [number[], number[]] =
        f === '1v3'
          ? [all.slice(0, few), all.slice(few)]
          : f === '2v2'
            ? [all.slice(0, n >> 1), all.slice(n >> 1)]
            : f === 'duel'
              ? [[0], [1]]
              : [all, []];
      for (;;) {
        minigameOverride.id = g.params.mgtest;
        await this.minigame(f, teams, 5);
      }
    }
    if (!g.params.autoplay) await this.intro();
    this.name = 'TurnOrder';
    store.stateName.value = this.name;
    await this.do({ kind: 'continue' });
    for (;;) {
      if (s.disposed) return;
      const ph = s.state.phase;
      this.name = ph.kind === 'roundEnd' || ph.kind === 'duel' ? 'RoundEnd' : 'BoardTurn';
      store.stateName.value = this.name;
      if (ph.kind === 'gameOver') {
        this.suspend = true;
        g.goto(g.make('Results', s, this.lastEvents));
        return;
      }
      if (ph.kind === 'roundEnd') {
        const result = await this.minigame(ph.format, ph.teams, 0);
        await this.do({ kind: 'minigameResult', result });
        continue;
      }
      if (ph.kind === 'duel') {
        const result = await this.minigame('duel', [[ph.slot], [ph.target]], ph.wager);
        await this.do({ kind: 'minigameResult', result });
        continue;
      }
      if (ph.kind === 'start' || ph.kind === 'turnEnd') {
        await this.do({ kind: 'continue' });
        continue;
      }
      const slot = ph.slot;
      const cmd = s.isCpu(slot) ? await this.cpuCommand(slot) : await this.humanCommand(slot);
      if (s.disposed) return;
      await this.do(cmd);
    }
  }

  private minigame(format: MinigameFormat, teams: [number[], number[]], wager: number): Promise<MinigameResult> {
    const g = this.game;
    return new Promise((resolve) => {
      this.suspend = true;
      g.goto(g.make('Minigame', { session: this.s, format, teams, wager, back: this, resolve }));
    });
  }

  private async intro(): Promise<void> {
    const s = this.s;
    const look = s.bs.board.look;
    const start = look.get(s.state.players[0]!.space);
    const star = look.get(s.state.starSpace);
    const b = BOARD_DEF.cameraBounds;
    const mid = new THREE.Vector3((b.min[0]! + b.max[0]!) / 2, 2, (b.min[2]! + b.max[2]!) / 2);
    const off = s.bs.cam.offset(s.bs.cam.distance).clone();
    this.waitA = null;
    const skip = this.anyHumanA(() => s.bs.cam.skipCutscene());
    await s.bs.cam.cutscene(
      [
        start.clone().add(new THREE.Vector3(-10, 30, 30)),
        mid.clone().add(new THREE.Vector3(0, 34, 26)),
        star.clone().add(new THREE.Vector3(8, 18, 20)),
        star.clone().add(off),
      ],
      [start, mid, star, star],
      6,
    );
    skip();
    store.hint.value = null;
    s.bs.cam.setTarget(start, true);
  }

  /** resolve on any human's A press (returns a cancel fn) */
  private anyHumanA(fn: () => void): () => void {
    const humans = this.s.state.players.filter((p) => p.control === 'human').map((p) => p.slot);
    if (!humans.length) return () => {};
    store.hint.value = 'A: pular';
    let live = true;
    const check = () => {
      if (!live) return;
      if (humans.some((h) => this.game.input.get(h).a.pressed)) {
        live = false;
        fn();
        store.hint.value = null;
      }
    };
    this.pollers.push(check);
    return () => {
      live = false;
      this.pollers = this.pollers.filter((p) => p !== check);
      store.hint.value = null;
    };
  }
  private pollers: (() => void)[] = [];

  private async cpuCommand(slot: number): Promise<Command> {
    const s = this.s;
    const p = s.state.players[slot]!;
    const fast = this.fastFor(slot);
    const think = (BALANCE.cpuThinkMs / 1000) * (fast ? 0.3 : 1);
    const ph = s.state.phase;
    if (ph.kind === 'rolling') await s.bs.tweens.wait(fast ? 0.25 : 0.7);
    else await s.bs.tweens.wait(think);
    const cmd = decide(s.g, s.state, slot, p.difficulty, s.streams.cpu(slot));
    if (ph.kind === 'decision' && ph.decision.kind === 'junction' && cmd.kind === 'answer') {
      s.bs.showArrows(s.state.players[slot]!.space, ph.decision.options);
      s.bs.highlightArrow(ph.decision.options.indexOf(String(cmd.value)));
      await s.bs.tweens.wait(fast ? 0.2 : 0.6);
      s.bs.hideArrows();
    }
    return cmd;
  }

  private awaitA(slot: number): Promise<void> {
    return new Promise((resolve) => (this.waitA = { slot, resolve }));
  }

  private ask(slot: number, title: string, options: MenuOption[], extra: Partial<Parameters<typeof openMenu>[0]> = {}): Promise<number> {
    return new Promise((resolve) => {
      openMenu({ slot, title, options, onPick: resolve, ...extra });
    });
  }

  private async humanCommand(slot: number): Promise<Command> {
    const s = this.s;
    const st = s.state;
    const ph = st.phase;
    const p = st.players[slot]!;
    if (ph.kind === 'preRoll') {
      for (;;) {
        const legal = legalCommands(s.g, st);
        const usable = new Set(legal.filter((c) => c.kind === 'useItem').map((c) => (c as { item: ItemId }).item));
        const uniqueItems = [...new Set(p.items)];
        const opts: MenuOption[] = [
          { label: 'Rolar o dado', value: 'roll', icon: 'die' },
          ...uniqueItems.map((it) => ({
            label: `Usar ${ITEM_NAMES[it]}`,
            value: it,
            disabled: !usable.has(it) || p.status.usedItem,
            hint: ITEM_DESCRIPTIONS[it],
            icon: it,
          })),
          { label: 'Ver o mapa', value: 'map', icon: 'map' },
        ];
        const i = await this.ask(slot, `Vez de ${p.name}`, opts, { style: 'list' });
        const v = opts[i]!.value;
        if (v === 'roll') return { kind: 'roll' };
        if (v === 'map') {
          await this.viewMap(slot);
          continue;
        }
        return { kind: 'useItem', item: v as ItemId };
      }
    }
    if (ph.kind === 'rolling') {
      // jump with A; after 10 s the player jumps on their own
      store.hint.value = 'Aperte A para pular e bater no dado!';
      await Promise.race([this.awaitA(slot), s.bs.tweens.wait(BALANCE.autoHitSec)]);
      this.waitA = null;
      store.hint.value = null;
      return { kind: 'stopDie' };
    }
    if (ph.kind === 'decision') return { kind: 'answer', value: await this.humanDecision(slot, ph.decision) };
    return legalCommands(s.g, st)[0]!;
  }

  private dirLabel(from: string, to: string): string {
    const look = this.s.bs.board.look;
    const d = look.get(to).clone().sub(look.get(from));
    if (Math.abs(d.x) > Math.abs(d.z)) return d.x > 0 ? '→ Direita' : '← Esquerda';
    return d.z < 0 ? '↑ Cima' : '↓ Baixo';
  }

  private async humanDecision(slot: number, d: Decision): Promise<string | number | boolean> {
    const s = this.s;
    const p = s.state.players[slot]!;
    switch (d.kind) {
      case 'junction': {
        s.bs.showArrows(p.space, d.options);
        s.bs.highlightArrow(0);
        const opts = d.options.map((o) => {
          const sp = s.g.def.spaces.find((x) => x.id === o)!;
          const door = sp.type === 'passing:door';
          return { label: this.dirLabel(p.space, o) + (door ? ' (Porta da Chave)' : ''), value: o };
        });
        const i = await this.ask(slot, 'Para onde?', opts, { style: 'junction', onMove: (k) => s.bs.highlightArrow(k) });
        s.bs.hideArrows();
        return d.options[i]!;
      }
      case 'buyStar': {
        const can = p.coins >= d.price;
        const i = await this.ask(
          slot,
          'Torre da Estrela',
          [
            { label: `Comprar uma Estrela (${d.price} moedas)`, value: true, disabled: !can },
            { label: can ? 'Não, obrigado' : `Moedas insuficientes (${p.coins})`, value: false },
          ],
          { style: 'yesno', text: `Uma Estrela custa ${d.price} moedas.` },
        );
        return i === 0 && can;
      }
      case 'shop': {
        const full = p.items.length >= BALANCE.itemSlots;
        const opts: MenuOption[] = d.stock.map((it) => ({
          label: `${ITEM_NAMES[it.item]} — ${it.price}`,
          value: it.item,
          disabled: full || it.price > p.coins,
          hint: ITEM_DESCRIPTIONS[it.item],
          icon: it.item,
        }));
        opts.push({ label: 'Sair', value: '' });
        const i = await this.ask(slot, 'Loja de Itens', opts, {
          text: full ? 'Sua bolsa está cheia.' : `Você tem ${p.coins} moedas.`,
          canCancel: true,
          onCancel: () => {},
        });
        return opts[i]?.value === undefined ? '' : String(opts[i]!.value);
      }
      case 'bridgeToll': {
        const i = await this.ask(
          slot,
          'Pedágio da Ponte',
          [
            { label: `Pagar ${d.price} moedas`, value: true },
            { label: 'Recusar', value: false },
          ],
          { style: 'yesno', text: 'O caranguejo quer um pedágio para você passar.' },
        );
        return i === 0;
      }
      case 'chestPick': {
        s.bs.cam.shake(0);
        const i = await this.ask(
          slot,
          'Escolha um baú!',
          [
            { label: 'Esquerda', value: 0 },
            { label: 'Meio', value: 1 },
            { label: 'Direita', value: 2 },
          ],
          { style: 'row' },
        );
        return i;
      }
      case 'duelTarget': {
        const i = await this.ask(
          slot,
          'Duelo!',
          d.candidates.map((c) => ({ label: s.state.players[c]!.name, value: c })),
          { text: `Desafie alguém valendo até ${d.wager} moedas.` },
        );
        return d.candidates[i]!;
      }
    }
  }

  private viewMap(slot: number): Promise<void> {
    const s = this.s;
    s.bs.cam.enterMap();
    store.mapMode.value = true;
    store.hint.value = 'Mover: olhar o mapa · A/B: voltar';
    return new Promise((resolve) => {
      this.mapMode = {
        slot,
        resolve: () => {
          s.bs.cam.exitMap();
          store.mapMode.value = false;
          store.hint.value = null;
          this.mapMode = null;
          resolve();
        },
      };
    });
  }

  // ------------------------------------------------------------------ loop

  fixedUpdate(dt: number): void {
    const g = this.game;
    if (!this.session) return;
    for (const p of this.pollers.slice()) p();
    if (this.waitA && g.input.get(this.waitA.slot).a.pressed) {
      const w = this.waitA;
      this.waitA = null;
      w.resolve();
    }
    if (this.mapMode) {
      const inp = g.input.get(this.mapMode.slot);
      if (inp.a.pressed || inp.b.pressed) this.mapMode.resolve();
      else this.s.bs.cam.pan(inp.move.x, inp.move.y, 0, dt);
    }
  }

  frameUpdate(dt: number): void {
    const s = this.session;
    if (!s || s.disposed) return;
    s.bs.cam.shakeEnabled = store.options.value.shake;
    s.bs.tweens.timeScale = s.director.fast ? 3 : 1;
    s.director.frameUpdate(dt);
    s.bs.update(dt);
  }

  /** Debug hook: legal commands / state */
  debugState(): BoardState | null {
    return this.session?.state ?? null;
  }
}

