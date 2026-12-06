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
import { cloneState, createMatch, hashState } from '../../board/BoardState';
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
import { MINIGAMES } from '../../minigames/registry';
import type { MinigameDef } from '../../minigames/Minigame';
import { formatLabel } from '../../config/text';
import type { FollowMsg, ViewMsg } from '../../net/protocol';

export const BOARD_DEF = boardJson as unknown as BoardDef;

/**
 * Teams for a minigame played outside the board (mgtest, minigame mode). `order` lists the slots,
 * those who should get the small side / the duel first. Few-vs-many: 1 of 4, 2 of 5–6, 3 of 7–8
 * (the split the board's marks give most often).
 */
export function freeTeams(format: MinigameFormat, order: number[]): [number[], number[]] {
  const n = order.length;
  const few = n <= 4 ? 1 : n <= 6 ? 2 : 3;
  if (format === '1v3') return [order.slice(0, few), order.slice(few)];
  if (format === '2v2') {
    const all = order.slice().sort((a, b) => a - b);
    return [all.slice(0, n >> 1), all.slice(n >> 1)];
  }
  if (format === 'duel') return [[order[0]!], [order[1]!]];
  return [order.slice(), []];
}

const FORMAT_ORDER: MinigameFormat[] = ['ffa', '1v3', '2v2', 'duel'];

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
  /** online: number of board commands / control changes applied (host sends, follower checks) */
  private seq = 0;
  /** online follower: the board drifted; skip commands until the host's snapshot arrives */
  private desynced = false;

  constructor(
    private game: Game,
    private setup: MatchSetup,
  ) {}

  enter(): void {
    const g = this.game;
    store.screen.value = 'board';
    store.freePlay.value = !!this.setup.freePlay;
    if (!this.session) {
      this.session = new BoardSession(g, this.setup);
      store.recentGames.value = [];
      const s = this.session;
      // input: humans on their devices, CPUs silent (board AI decides commands directly)
      s.state.players.forEach((p, i) => g.input.bind(i, p.control === 'human' && !this.follower ? (this.setup.devices[i] ?? { kind: 'none' }) : { kind: 'none' }));
      for (let i = 0; i < MAX_SLOTS; i++) g.input.setCpu(i, null);
      const net = g.net;
      if (net?.isHost) {
        net.broadcast({ t: 'match', cfg: this.setup.cfg, freePlay: !!this.setup.freePlay });
        net.onPeerLeave = (peer) => this.dropPeer(peer);
        net.onNeedBoard = (peer) => net.s.sendTo(peer, { t: 'boardState', seq: this.seq, state: cloneState(s.state) });
      } else if (net && this.follower) net.onView = (v) => this.view(v);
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
    if (!this.setup.freePlay) g.prompts.setTags(s.state.players.map((p) => ({ target: s.bs.characters[p.slot]!.root, text: `J${p.slot + 1}`, color: PLAYER_LOOKS[p.color].ui })));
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
    if (!this.suspend) {
      this.session?.dispose();
      const net = this.game.net;
      if (net && net.onView && this.follower) net.onView = null;
    }
  }

  // ------------------------------------------------------------------ driver

  private get s(): BoardSession {
    return this.session!;
  }

  /** online guest: this board replays the host's commands */
  private get follower(): boolean {
    return !!this.setup.follower;
  }

  /** online host: tell the guests about a view-only change */
  private v(msg: ViewMsg): void {
    if (this.game.net?.isHost) this.game.net.broadcast({ t: 'view', v: msg });
  }

  private showArrows(from: string, options: string[]): void {
    this.s.bs.showArrows(from, options);
    this.v({ k: 'arrows', from, options });
  }
  private highlightArrow(i: number): void {
    this.s.bs.highlightArrow(i);
    this.v({ k: 'highlight', i });
  }
  private hideArrows(): void {
    this.s.bs.hideArrows();
    this.v({ k: 'hideArrows' });
  }

  private fastFor(slot: number | null): boolean {
    const g = this.game;
    if (g.params.fast) return true;
    return store.options.value.fastForward && slot !== null && this.s.isCpu(slot);
  }

  private async present(ev: GameEvent[], fast?: boolean): Promise<void> {
    const s = this.s;
    const ph = s.state.phase;
    s.director.fast = fast ?? (this.fastFor('slot' in ph ? ph.slot : null) || this.game.params.fast);
    this.lastEvents = ev;
    await s.director.enqueue(ev, s.state);
  }

  private do(cmd: Command): Promise<void> {
    const s = this.s;
    const ev = apply(s.g, s.state, cmd);
    const net = this.game.net;
    if (net?.isHost) {
      const ph = s.state.phase;
      const fast = this.fastFor('slot' in ph ? ph.slot : null) || this.game.params.fast;
      net.broadcast({ t: 'cmd', seq: ++this.seq, cmd, hash: hashState(s.state), fast });
      return this.present(ev, fast);
    }
    return this.present(ev);
  }

  private async run(): Promise<void> {
    const s = this.s;
    const g = this.game;
    await s.bs.compile(g.renderer);
    s.bs.setStarSpace(s.state.starSpace);
    s.bs.setPiles(s.state.coinPiles);
    if (this.follower) return this.follow();
    if (g.params.mgtest && !g.net) {
      const f = g.params.mgFormat as MinigameFormat;
      const teams = freeTeams(f, s.state.players.map((p) => p.slot));
      for (;;) {
        minigameOverride.id = g.params.mgtest;
        await this.minigame(f, teams, 5);
      }
    }
    if (this.setup.freePlay) return this.freePlay();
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

  private minigame(format: MinigameFormat, teams: [number[], number[]], wager: number, play?: number, follow?: Extract<FollowMsg, { t: 'mgEnter' }>): Promise<MinigameResult> {
    const g = this.game;
    return new Promise((resolve) => {
      this.suspend = true;
      g.goto(
        g.make('Minigame', {
          session: this.s,
          format,
          teams,
          wager,
          back: this,
          resolve,
          ...(play !== undefined ? { play } : {}),
          ...(follow ? { follow: { id: follow.id, picked: follow.picked, rng: follow.rng } } : {}),
        }),
      );
    });
  }

  // ------------------------------------------------------------------ online

  /** Online guest: replay the host's board commands, in order, through the same rules + Director. */
  private async follow(): Promise<void> {
    const s = this.s;
    const g = this.game;
    const net = g.net;
    if (!net) return;
    if (this.setup.freePlay) {
      this.name = 'MinigameMenu';
      store.stateName.value = this.name;
      s.bs.cam.setTarget(s.bs.board.look.get(s.state.players[0]!.space), true);
    } else if (!g.params.autoplay) await this.intro(true);
    for (;;) {
      if (s.disposed) return;
      if (!this.setup.freePlay && s.state.phase.kind === 'gameOver') {
        this.suspend = true;
        g.goto(g.make('Results', s, this.lastEvents));
        return;
      }
      const m = await net.s.follow.next();
      if (s.disposed || g.net !== net) return;
      if (m.t === 'cmd') {
        if (m.seq <= this.seq || this.desynced) continue;
        this.seq = m.seq;
        let ev: GameEvent[];
        try {
          ev = apply(s.g, s.state, m.cmd);
        } catch {
          this.lostSync();
          continue;
        }
        if (hashState(s.state) !== m.hash) this.lostSync();
        const ph = s.state.phase;
        this.name = ph.kind === 'roundEnd' || ph.kind === 'duel' ? 'RoundEnd' : 'BoardTurn';
        store.stateName.value = this.name;
        await this.present(ev, m.fast);
      } else if (m.t === 'mgEnter') {
        await this.minigame(m.format, m.teams, m.wager, m.play ?? undefined, m);
      } else this.boardMsg(m);
    }
  }

  /** follower: the board drifted from the host's; ask for a snapshot */
  private lostSync(): void {
    if (this.desynced) return;
    this.desynced = true;
    console.warn('[net] board out of sync: asking the host for its state');
    this.game.net?.toHost({ t: 'needBoard' });
  }

  /** follower: board messages that may also arrive during a minigame (control changes, snapshots) */
  boardMsg(m: FollowMsg): void {
    const s = this.session;
    if (!s || s.disposed) return;
    if (m.t === 'control') {
      if (m.seq <= this.seq) return;
      this.seq = m.seq;
      s.state.players[m.slot]!.control = 'cpu';
      s.syncHud();
      if (!this.desynced && hashState(s.state) !== m.hash) this.lostSync();
    } else if (m.t === 'boardState') {
      const st = s.state as unknown as Record<string, unknown>;
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, m.state);
      this.seq = m.seq;
      this.desynced = false;
      s.bs.setStarSpace(s.state.starSpace);
      s.bs.setPiles(s.state.coinPiles);
      s.bs.snapAll();
      s.syncHud();
    }
  }

  /** follower: view-only changes the host made outside the Director */
  private view(v: ViewMsg): void {
    const s = this.session;
    if (!s || s.disposed) return;
    switch (v.k) {
      case 'arrows':
        s.bs.showArrows(v.from, v.options);
        break;
      case 'highlight':
        s.bs.highlightArrow(v.i);
        break;
      case 'hideArrows':
        s.bs.hideArrows();
        break;
      case 'shake':
        s.bs.cam.shake(0);
        break;
      case 'skipIntro':
        s.bs.cam.skipCutscene();
        break;
      case 'map':
        if (v.on) s.bs.cam.enterMap();
        else s.bs.cam.exitMap();
        break;
      case 'pan':
        s.bs.cam.pan(v.x, v.y, 0, v.dt);
        break;
    }
  }

  /** Host: a guest left: their players become CPUs (on every computer), mid-turn included. */
  private dropPeer(peer: string): void {
    const s = this.session;
    const g = this.game;
    if (!s || s.disposed) return;
    for (let slot = 0; slot < s.state.players.length; slot++) {
      const d = g.input.device(slot);
      if (d.kind !== 'remote' || d.peer !== peer) continue;
      g.input.bind(slot, { kind: 'none' });
      s.state.players[slot]!.control = 'cpu';
      g.net?.broadcast({ t: 'control', seq: ++this.seq, slot, hash: hashState(s.state) });
      s.syncHud();
      // unblock whatever was waiting for that player
      const m = store.menu.value;
      if (m && m.slot === slot) {
        const out = m.options.findIndex((o) => !o.disabled && (o.value === '' || o.value === false));
        g.nav.pick(m, out >= 0 ? out : m.selected);
      }
      if (this.waitA?.slot === slot) {
        const w = this.waitA;
        this.waitA = null;
        w.resolve();
      }
      if (this.mapMode?.slot === slot) this.mapMode.resolve();
      (g.state as Partial<{ onSlotCpu(slot: number): void }> | null)?.onSlotCpu?.(slot);
    }
  }

  // ------------------------------------------------------------------ minigame mode

  /** Minigame mode (title → "Minijogos"): pick a game and a format, play it, back to the list. */
  private async freePlay(): Promise<void> {
    const s = this.s;
    const g = this.game;
    this.name = 'MinigameMenu';
    store.stateName.value = this.name;
    s.bs.cam.setTarget(s.bs.board.look.get(s.state.players[0]!.space), true);
    // humans first: they get the duel and the small side of few-vs-many
    const order = [...s.state.players.filter((p) => p.control === 'human'), ...s.state.players.filter((p) => p.control !== 'human')].map((p) => p.slot);
    let gameIndex = 0;
    let formatIndex = 0;
    let play = 0;
    for (;;) {
      const games = MINIGAMES.slice().sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
      const options = [...games.map((d) => ({ label: d.title, value: d.id, hint: d.instructions })), { label: 'Voltar à tela inicial', value: 'quit' }];
      gameIndex = await this.ask(-1, 'Escolha um minijogo', options, { style: 'list', selected: gameIndex, columns: 2 });
      if (s.disposed) return;
      const def = games[gameIndex];
      if (!def) {
        g.goto(g.make('Title'));
        return;
      }
      const format = await this.askFormat(def, formatIndex, order);
      if (s.disposed) return;
      if (!format) continue;
      formatIndex = FORMAT_ORDER.indexOf(format);
      minigameOverride.id = def.id;
      await this.minigame(format, freeTeams(format, order), 0, ++play);
      if (s.disposed) return;
    }
  }

  /** Format menu for one game; null = back to the game list. Skipped when the game has one format. */
  private async askFormat(def: MinigameDef, prefer: number, order: number[]): Promise<MinigameFormat | null> {
    const formats = FORMAT_ORDER.filter((f) => def.formats.includes(f));
    if (formats.length === 1) return formats[0]!;
    const names = this.s.names;
    const who = (slots: number[]) => slots.map((k) => names[k]).join(', ');
    const hint = (f: MinigameFormat) => {
      const t = freeTeams(f, order);
      if (f === 'ffa') return 'Todos jogam por si.';
      if (f === 'duel') return `${names[t[0][0]!]} contra ${names[t[1][0]!]}.`;
      return `${who(t[0])} contra ${who(t[1])}.`;
    };
    const sel = Math.max(0, formats.indexOf(FORMAT_ORDER[prefer] ?? 'ffa'));
    const options = [...formats.map((f) => ({ label: formatLabel(f, freeTeams(f, order)), value: f, hint: hint(f) })), { label: 'Voltar', value: 'back' }];
    const i = await new Promise<number>((resolve) => {
      void this.ask(-1, def.title, options, { text: 'Escolha o formato', style: 'list', selected: sel, canCancel: true, onCancel: () => resolve(-1) }).then(resolve);
    });
    return formats[i] ?? null;
  }

  private async intro(follower = false): Promise<void> {
    const s = this.s;
    const look = s.bs.board.look;
    const start = look.get(s.state.players[0]!.space);
    const star = look.get(s.state.starSpace);
    const b = BOARD_DEF.cameraBounds;
    const mid = new THREE.Vector3((b.min[0]! + b.max[0]!) / 2, 2, (b.min[2]! + b.max[2]!) / 2);
    const off = s.bs.cam.offset(s.bs.cam.distance).clone();
    this.waitA = null;
    const skip = follower
      ? () => {}
      : this.anyHumanA(() => {
          s.bs.cam.skipCutscene();
          this.v({ k: 'skipIntro' });
        });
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
    if (!follower) store.hint.value = null;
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
      this.showArrows(s.state.players[slot]!.space, ph.decision.options);
      this.highlightArrow(ph.decision.options.indexOf(String(cmd.value)));
      await s.bs.tweens.wait(fast ? 0.2 : 0.6);
      this.hideArrows();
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
        this.showArrows(p.space, d.options);
        this.highlightArrow(0);
        const opts = d.options.map((o) => {
          const sp = s.g.def.spaces.find((x) => x.id === o)!;
          const door = sp.type === 'passing:door';
          return { label: this.dirLabel(p.space, o) + (door ? ' (Porta da Chave)' : ''), value: o };
        });
        const i = await this.ask(slot, 'Para onde?', opts, { style: 'junction', onMove: (k) => this.highlightArrow(k) });
        this.hideArrows();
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
        this.v({ k: 'shake' });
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
    this.v({ k: 'map', on: true });
    store.mapMode.value = true;
    store.hint.value = 'Mover: olhar o mapa · A/B: voltar';
    return new Promise((resolve) => {
      this.mapMode = {
        slot,
        resolve: () => {
          s.bs.cam.exitMap();
          this.v({ k: 'map', on: false });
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
      else {
        this.s.bs.cam.pan(inp.move.x, inp.move.y, 0, dt);
        if (inp.move.x || inp.move.y) this.v({ k: 'pan', x: inp.move.x, y: inp.move.y, dt });
      }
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

