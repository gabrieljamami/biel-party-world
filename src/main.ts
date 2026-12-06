/** Boot (TDD §5): renderer, loop, input, audio, assets, bake, Game → Title. */
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import { render, h } from 'preact';
import { createRenderer } from './core/renderer';
import { InputManager } from './core/InputManager';
import { AudioBus } from './core/AudioBus';
import { AssetRegistry } from './assets/AssetRegistry';
import { Loop } from './core/Loop';
import { Game, readParams } from './core/Game';
import { store, uiActions, type Menu } from './ui/store';
import { App } from './ui/App';
import { boardAssetIds } from './board-view/BoardBuilder';
import { BOARD_DEF, BoardPlayState } from './core/states/BoardPlayState';
import { TitleState } from './core/states/TitleState';
import { SetupState, type MatchSetup } from './core/states/SetupState';
import { MinigameState, type MinigameArgs } from './core/states/MinigameState';
import { ResultsState } from './core/states/ResultsState';
import { LobbyState } from './core/states/LobbyState';
import type { BoardSession } from './core/states/BoardPlayState';
import type { GameEvent } from './board/types';
import { bakeAll, ICON_IDS } from './assets/bake';
import { CHARACTER_IDS, CHARACTERS } from './config/characters';
import { SLOT_COLORS } from './config/palette';
import { DebugOverlay } from './debug/DebugOverlay';
import { installConsole } from './debug/commands';
import type { AssetId } from './assets/manifest.gen';
import './minigames/all';

const stage = document.getElementById('stage')!;
const uiRoot = document.getElementById('ui')!;
render(h(App, {}), uiRoot);

const renderer = createRenderer(stage);
const input = new InputManager();
const audio = new AudioBus();
const reg = new AssetRegistry();
const params = readParams();

let overlay: DebugOverlay | null = null;
const loop = new Loop(renderer, {
  fixedUpdate: (dt, tick) => game.fixedUpdate(dt, tick),
  frameUpdate: (dt, alpha) => {
    game.frameUpdate(dt, alpha);
    overlay?.frame(dt);
  },
  render: () => game.render(),
});
const game = new Game(renderer, input, audio, reg, loop, params, uiRoot);
game.register('Title', () => new TitleState(game));
game.register('Setup', ((mode?: 'party' | 'minigames') => new SetupState(game, mode)) as never);
game.register('Board', ((setup: MatchSetup) => new BoardPlayState(game, setup)) as never);
game.register('Minigame', ((args: MinigameArgs) => new MinigameState(game, args)) as never);
game.register('Results', ((s: BoardSession, ev: GameEvent[]) => new ResultsState(game, s, ev)) as never);
game.register('Lobby', () => new LobbyState(game));

uiActions.menuPick = ((m: Menu, i: number) => {
  // online guest: the menu is the host's; the pick travels there
  if (m.remote) game.net?.toHost({ t: 'menuPick', id: m.id, i });
  else game.nav.pick(m, i);
}) as never;
uiActions.menuHover = ((m: Menu, i: number) => {
  if (m.remote) {
    game.net?.toHost({ t: 'menuHover', id: m.id, i });
    return;
  }
  const cur = store.menu.value;
  if (cur && cur.id === m.id && cur.selected !== i && !cur.options[i]?.disabled) {
    store.menu.value = { ...cur, selected: i };
    cur.onMove?.(i);
  }
}) as never;

uiActions.netLeave = (() => game.leaveRoom()) as never;
uiActions.netStay = (() => (store.netLeave.value = false)) as never;

// audio unlocks on the first gesture (TDD §14.4)
input.onAnyInput = () => audio.unlock();
addEventListener('pointerdown', () => audio.unlock());
input.onPadDisconnect = (index) => {
  if (game.state?.pausable && !game.net) game.setPaused(true);
  store.toast.value = { key: Date.now(), text: `Reconecte o controle (controle ${index + 1})` };
};

// resize: renderer + current camera
const resize = () => {
  const w = stage.clientWidth || innerWidth;
  const hh = stage.clientHeight || innerHeight;
  renderer.setSize(w, hh, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  game.sm.resize(w, hh);
};
new ResizeObserver(resize).observe(stage);
resize();

if (params.debug) {
  overlay = new DebugOverlay(uiRoot, renderer, loop);
  installConsole(game, uiRoot);
}

async function boot() {
  store.screen.value = 'boot';
  loop.start();
  const ids = new Set<AssetId>([
    ...boardAssetIds(BOARD_DEF),
    ...CHARACTER_IDS.map((c) => CHARACTERS[c].asset),
    'Star',
    'Fruit',
    'Heart',
    'Cube_Grass_Single',
    'Cube_Bricks',
    ...ICON_IDS,
  ]);
  await reg.preload([...ids], (p) => (store.loading.value = { progress: p * 0.9, label: 'Carregando as ilhas…' }));
  store.loading.value = { progress: 0.92, label: 'Pintando os retratos…' };
  game.baked = await bakeAll(
    renderer,
    reg,
    CHARACTER_IDS.flatMap((character) => SLOT_COLORS.map((color) => ({ color, character }))),
  );
  const icons: Record<string, string> = { ...game.baked.icons };
  for (const [k, url] of Object.entries(game.baked.portraits)) icons[`portrait:${k}`] = url;
  store.icons.value = icons;
  store.loading.value = null;
  game.goto(game.make('Title'));
  Object.assign(window, { __game: game, __store: store });
  addEventListener('pagehide', () => game.net?.close());
}

boot().catch((e) => {
  console.error(e);
  store.loading.value = { progress: 0, label: `Falha ao carregar: ${String(e)}` };
});
