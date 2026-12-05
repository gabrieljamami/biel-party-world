import * as THREE from 'three';
import type { Game, GameStateNode } from '../Game';
import { MAX_SLOTS } from '../InputManager';
import { store, openMenu } from '../../ui/store';
import { createLightRig, skyTexture } from '../stage';
import { CharacterView } from '../../players/CharacterView';
import { InstancedProp } from '../../assets/InstancedProp';
import { AssetRegistry } from '../../assets/AssetRegistry';
import type { AssetInstance } from '../../assets/AssetRegistry';

/** Title: logo, Play / Options, a bunny on a grass tile among clouds (PRD §8). */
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
    if (g.params.autoplay) {
      queueMicrotask(() => g.goto(g.make('Setup')));
      return;
    }
    this.menu();
  }

  private menu(): void {
    const g = this.game;
    openMenu({
      slot: -1,
      title: '',
      style: 'list',
      options: [
        { label: 'Jogar', value: 'play' },
        { label: 'Controles', value: 'controls' },
        { label: 'Opções', value: 'options' },
      ],
      onPick: (i) => {
        g.audio.unlock();
        if (i === 0) g.goto(g.make('Setup'));
        else if (i === 1) g.openControls(() => this.menu());
        else g.openOptions(() => this.menu());
      },
    });
  }

  exit(): void {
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
