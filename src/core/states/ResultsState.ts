/**
 * BonusStars → FinalResults (PRD §3.3, §8): reveal bonus stars one at a time, then a podium of
 * tile stacks (heights 3/2/1) with the ranking and stats, and Play Again / Title.
 */
import * as THREE from 'three';
import type { Game, GameStateNode } from '../Game';
import type { BoardSession } from './BoardPlayState';
import type { GameEvent } from '../../board/types';
import { store, openMenu, type ResultsUi } from '../../ui/store';
import { createLightRig, skyTexture } from '../stage';
import { Tweens } from '../tween';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';
import { InstancedProp } from '../../assets/InstancedProp';
import { buildMatch } from './SetupState';

const BONUS_TITLES = { minigame: 'Estrela dos Minigames', coin: 'Estrela das Moedas', event: 'Estrela dos Eventos' } as const;
const BONUS_TEXT = { minigame: 'mais moedas em minigames', coin: 'mais moedas de uma vez', event: 'mais casas de evento' } as const;

export class ResultsState implements GameStateNode {
  name = 'BonusStars';
  readonly pausable = false;
  private scene = new THREE.Scene();
  private rig: ReturnType<typeof createLightRig> | null = null;
  private camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 200);
  private tweens = new Tweens();
  private tiles: AssetInstance[] = [];
  private clouds: InstancedProp | null = null;
  private skip = false;
  private t = 0;
  private disposed = false;

  constructor(
    private game: Game,
    private session: BoardSession,
    private finalEvents: GameEvent[],
  ) {}

  private ui(p: Partial<ResultsUi>) {
    store.results.value = { ...store.results.value!, ...p };
  }

  enter(): void {
    const g = this.game;
    store.screen.value = 'results';
    g.prompts.clear();
    const st = this.session.state;
    const bonus = this.finalEvents.filter((e): e is Extract<GameEvent, { kind: 'bonusStar' }> => e.kind === 'bonusStar');
    const over = this.finalEvents.find((e): e is Extract<GameEvent, { kind: 'gameOver' }> => e.kind === 'gameOver');
    const ranking = over?.ranking ?? (st.phase.kind === 'gameOver' ? st.phase.ranking : st.players.map((p) => p.slot));
    store.results.value = {
      phase: 'bonus',
      bonus: bonus.map((b) => ({ title: `${BONUS_TITLES[b.bonus]} — ${BONUS_TEXT[b.bonus]}`, slots: b.slots, values: b.values, revealed: false })),
      ranking,
      stats: st.players.map((p) => ({
        slot: p.slot,
        coins: p.coins,
        stars: p.stars,
        minigameCoins: p.stats.minigameCoins,
        maxCoins: p.stats.maxCoins,
        eventLandings: p.stats.eventLandings,
        spacesMoved: p.stats.spacesMoved,
      })),
    };
    // HUD shows the totals before bonus stars, then counts them up
    const bonusCount = st.players.map((p) => bonus.filter((b) => b.slots.includes(p.slot)).length);
    store.hud.value = store.hud.value.map((h) => ({ ...h, stars: st.players[h.slot]!.stars - bonusCount[h.slot]!, active: false, coins: st.players[h.slot]!.coins }));
    // podium scene
    this.scene.background = skyTexture();
    this.rig = createLightRig(this.scene, 10, 2048);
    const order = ranking;
    const heights = [3, 2, 1, 0];
    // 1st–3rd on the podium, the rest on the ground beside it
    const xs = [0, -2.2, 2.2, 4.4, -4.4, 6.6, -6.6, 8.8];
    order.forEach((slot, place) => {
      const h = heights[Math.min(place, 3)]!;
      for (let y = 0; y < Math.max(1, h); y++) {
        const tile = g.reg.instance(y === h - 1 || h === 0 ? 'Cube_Grass_Single' : 'Cube_Bricks', { scale: 1 });
        tile.position.set(xs[place]!, y * 2 - (h === 0 ? 2 : 0), 0);
        this.scene.add(tile);
        this.tiles.push(tile);
      }
      const v = this.session.bs.characters[slot]!;
      this.scene.add(v.root);
      v.root.visible = true;
      v.root.scale.setScalar(1);
      v.squash = 1;
      v.root.position.set(xs[place]!, Math.max(1, h) * 2 - 1 - (h === 0 ? 2 : 0), 0);
      v.setYaw(0);
      void v.play(place === 0 ? 'happy' : place === order.length - 1 ? 'sad' : 'idle');
    });
    this.clouds = new InstancedProp(g.reg, 'Cloud_1', 5, { castShadow: false, receiveShadow: false });
    this.scene.add(this.clouds.group);
    this.camera.position.set(1, 9.2, 34);
    this.camera.lookAt(1, 9.2, 0);
    g.sm.set(this.scene, this.camera);
    g.audio.playMusic('title');
    void this.reveal(bonusCount);
  }

  private async reveal(bonusCount: number[]): Promise<void> {
    const g = this.game;
    const fast = g.params.fast;
    const st = this.session.state;
    const res = store.results.value!;
    for (let i = 0; i < res.bonus.length; i++) {
      await this.tweens.wait(this.skip || fast ? 0.2 : 1.4);
      if (this.disposed) return;
      const b = store.results.value!.bonus.map((x, k) => (k === i ? { ...x, revealed: true } : x));
      this.ui({ bonus: b });
      g.audio.play('star');
      for (const slot of b[i]!.slots) store.hud.value = store.hud.value.map((h) => (h.slot === slot ? { ...h, stars: h.stars + 1 } : h));
      await this.tweens.wait(this.skip || fast ? 0.2 : 1.6);
    }
    void bonusCount;
    await this.tweens.wait(fast ? 0.2 : 0.8);
    if (this.disposed) return;
    this.name = 'FinalResults';
    store.stateName.value = this.name;
    this.ui({ phase: 'podium' });
    g.audio.play('win');
    store.hud.value = store.hud.value.map((h) => ({ ...h, stars: st.players[h.slot]!.stars }));
    if (g.params.autoplay) {
      (window as unknown as { __autoplayDone?: boolean }).__autoplayDone = true;
      return;
    }
    // online guest: the host's menu is mirrored (and decides what happens next)
    if (this.session.setup.follower) return;
    openMenu({
      slot: -1,
      title: '',
      style: 'row',
      options: [
        { label: 'Jogar de novo', value: 'again' },
        { label: 'Montar a festa', value: 'setup' },
        { label: 'Tela inicial', value: 'title' },
      ],
      onPick: (i) => {
        if (i === 0 && g.lastSetup) {
          const devices = this.session.setup.devices;
          const seed = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 0;
          g.goto(g.make('Board', buildMatch(g.lastSetup, devices, seed)));
        } else if (i === 1) g.goto(g.make('Setup'));
        else g.goto(g.make('Title'));
      },
    });
  }

  exit(): void {
    this.disposed = true;
    this.tweens.drop();
    this.tiles.forEach((t) => AssetRegistry.disposeInstance(t));
    this.clouds?.dispose();
    this.session.dispose();
    this.rig?.dispose();
    this.scene.clear();
    store.results.value = null;
  }

  fixedUpdate(): void {
    if (store.results.value?.phase === 'bonus') {
      for (const d of this.game.input.deviceInputs()) if (d.input.a.pressed) this.skip = true;
    }
  }

  frameUpdate(dt: number): void {
    this.t += dt;
    this.tweens.update(dt);
    for (const v of this.session.bs.characters) v.update(dt);
    if (this.clouds) {
      const m = new THREE.Matrix4();
      for (let i = 0; i < 5; i++) {
        InstancedProp.compose(m, ((i * 9 + this.t * 0.5) % 50) - 25, 6 + (i % 2) * 3, -14 - (i % 3) * 4, i, 1.2);
        this.clouds.setMatrixAt(i, m);
      }
      this.clouds.setCount(5);
      this.clouds.commit();
    }
    this.camera.position.x = 1 + Math.sin(this.t * 0.3) * 1.2;
    this.camera.lookAt(1, 9.2, 0);
  }
}
