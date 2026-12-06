import * as THREE from 'three';
import type { Game, GameStateNode } from '../Game';
import { MAX_SLOTS } from '../InputManager';
import { store, openMenu, uiActions, showToast } from '../../ui/store';
import { Online, netReason } from '../../net/online';
import { isRoomCode, normaliseCode } from '../../net/Transport';
import { createLightRig, skyTexture } from '../stage';
import { CharacterView } from '../../players/CharacterView';
import { InstancedProp } from '../../assets/InstancedProp';
import { AssetRegistry } from '../../assets/AssetRegistry';
import type { AssetInstance } from '../../assets/AssetRegistry';

/** Title: logo, Play / Minigames / Controls / Options, a bunny on a grass tile among clouds (PRD §8). */
export class TitleState implements GameStateNode {
  readonly name = 'Title';
  private scene = new THREE.Scene();
  private rig: ReturnType<typeof createLightRig> | null = null;
  private camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 200);
  private bunny: CharacterView | null = null;
  private tile: AssetInstance | null = null;
  private clouds: InstancedProp | null = null;
  private t = 0;
  private waveT = 3;

  constructor(private game: Game) {}

  enter(): void {
    const g = this.game;
    store.screen.value = 'title';
    store.hud.value = [];
    store.round.value = null;
    store.freePlay.value = false;
    store.setup.value = null;
    store.minigame.value = null;
    store.hint.value = null;
    store.mapMode.value = false;
    // back on the title screen = out of any online room
    if (g.net) {
      const net = g.net;
      g.net = null;
      net.close();
    }
    store.netJoin.value = null;
    store.netStatus.value = null;
    uiActions.netJoin = ((code: string) => void this.join(code)) as never;
    uiActions.netJoinCancel = (() => this.closeJoin()) as never;
    g.prompts.clear();
    g.timeScale = 1;
    g.loop.speed = 1;
    g.input.enabled = true;
    for (let s = 0; s < MAX_SLOTS; s++) g.input.setCpu(s, null);
    this.scene.background = skyTexture();
    this.rig = createLightRig(this.scene, 6, 1024);
    this.tile = g.reg.instance('Cube_Grass_Single', { scale: 1 });
    // stand to the right of the centred menu
    this.tile.position.set(2.4, -1, 0);
    this.scene.add(this.tile);
    this.bunny = new CharacterView(g.reg, 'blue');
    this.bunny.root.position.x = 2.4;
    this.scene.add(this.bunny.root);
    this.clouds = new InstancedProp(g.reg, 'Cloud_2', 6, { castShadow: false, receiveShadow: false });
    this.scene.add(this.clouds.group);
    this.camera.position.set(1.6, 2.6, 7.5);
    this.camera.lookAt(0, 1.1, 0);
    g.sm.set(this.scene, this.camera);
    g.audio.playMusic('title');
    // links: ?room=CODE joins a room, ?host=CODE (tests) creates one
    const auto = this.firstEnter && (g.params.room || g.params.host);
    this.firstEnter = false;
    TitleState.booted = true;
    if (auto && g.params.host) {
      void this.host('party', normaliseCode(g.params.host));
      return;
    }
    if (auto && g.params.room) {
      void this.join(g.params.room);
      return;
    }
    if (g.params.autoplay && !g.params.room) {
      queueMicrotask(() => g.goto(g.make('Setup')));
      return;
    }
    this.menu();
  }

  static booted = false;
  private firstEnter = !TitleState.booted;

  private onlineMenu(): void {
    const g = this.game;
    openMenu({
      slot: -1,
      title: 'Jogar online',
      text: 'Cada amigo joga no próprio computador. Quem cria a sala recebe um código para passar aos outros.',
      style: 'list',
      canCancel: true,
      onCancel: () => this.menu(),
      options: [
        { label: 'Criar sala: festa', value: 'party' },
        { label: 'Criar sala: minijogos', value: 'minigames' },
        { label: 'Entrar numa sala', value: 'join' },
        { label: 'Voltar', value: 'back' },
      ],
      onPick: (i) => {
        g.audio.unlock();
        if (i === 0) void this.host('party');
        else if (i === 1) void this.host('minigames');
        else if (i === 2) this.openJoin();
        else this.menu();
      },
    });
  }

  private async host(mode: 'party' | 'minigames', code?: string): Promise<void> {
    const g = this.game;
    store.netStatus.value = 'Criando a sala…';
    try {
      const net = await Online.host(g, code);
      if (g.state !== this) {
        net.close();
        return;
      }
      g.net = net;
      store.netStatus.value = null;
      g.goto(g.make('Setup', mode));
    } catch (e) {
      store.netStatus.value = null;
      showToast(netReason(e instanceof Error ? e.message : String(e)));
      this.onlineMenu();
    }
  }

  private openJoin(): void {
    store.menu.value = null;
    store.netJoin.value = { code: '', error: '' };
  }

  private closeJoin(): void {
    store.netJoin.value = null;
    this.onlineMenu();
  }

  private async join(raw: string): Promise<void> {
    const g = this.game;
    const code = normaliseCode(raw);
    if (!isRoomCode(code)) {
      store.netJoin.value = { code: raw, error: 'O código tem 5 letras/números.' };
      return;
    }
    store.netJoin.value = null;
    store.menu.value = null;
    store.netStatus.value = `Entrando na sala ${code}…`;
    try {
      const net = await Online.join(g, code);
      if (g.state !== this) {
        net.close();
        return;
      }
      g.net = net;
      store.netStatus.value = null;
      g.goto(g.make('Lobby'));
    } catch (e) {
      store.netStatus.value = null;
      const why = netReason(e instanceof Error ? e.message : String(e));
      store.netJoin.value = { code, error: why };
    }
  }

  private menu(): void {
    const g = this.game;
    openMenu({
      slot: -1,
      title: '',
      style: 'list',
      options: [
        { label: 'Jogar', value: 'play' },
        { label: 'Minijogos', value: 'minigames' },
        { label: 'Jogar online', value: 'online' },
        { label: 'Controles', value: 'controls' },
        { label: 'Opções', value: 'options' },
      ],
      onPick: (i) => {
        g.audio.unlock();
        if (i === 0) g.goto(g.make('Setup', 'party'));
        else if (i === 1) g.goto(g.make('Setup', 'minigames'));
        else if (i === 2) this.onlineMenu();
        else if (i === 3) g.openControls(() => this.menu());
        else g.openOptions(() => this.menu());
      },
    });
  }

  exit(): void {
    delete uiActions.netJoin;
    delete uiActions.netJoinCancel;
    store.netJoin.value = null;
    this.bunny?.dispose();
    if (this.tile) AssetRegistry.disposeInstance(this.tile);
    this.clouds?.dispose();
    this.rig?.dispose();
    this.scene.clear();
  }

  fixedUpdate(): void {}

  frameUpdate(dt: number): void {
    this.t += dt;
    const m = new THREE.Matrix4();
    if (this.clouds) {
      for (let i = 0; i < 6; i++) {
        const x = ((i * 7 + this.t * (0.4 + i * 0.07)) % 40) - 20;
        InstancedProp.compose(m, x, -2 + (i % 3) * 2.6, -14 - (i % 2) * 6, i, 0.7 + (i % 3) * 0.25);
        this.clouds.setMatrixAt(i, m);
      }
      this.clouds.setCount(6);
      this.clouds.commit();
    }
    if (this.bunny) {
      this.bunny.setYaw(Math.sin(this.t * 0.6) * 0.35);
      this.waveT -= dt;
      if (this.waveT <= 0) {
        this.waveT = 6;
        void this.bunny.play('wave', { once: true });
      }
      this.bunny.update(dt);
    }
    this.camera.position.x = 1.6 + Math.sin(this.t * 0.25) * 0.6;
    this.camera.lookAt(0, 1.1, 0);
  }
}
