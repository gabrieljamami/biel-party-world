/**
 * Online guest: the host's party setup, mirrored. This computer's keyboards and pads are sent to the
 * host (Game.fixedUpdate → Online.sendInput): A joins, B leaves, ↑↓ character, ←→ colour of your own
 * card. C (keyboard) types your name here; it is sent to the host when done. Esc: leave the room.
 */
import type { Game, GameStateNode } from '../Game';
import { MAX_SLOTS } from '../InputManager';
import { store, uiActions } from '../../ui/store';

export class LobbyState implements GameStateNode {
  readonly name = 'Lobby';

  constructor(private game: Game) {}

  enter(): void {
    const g = this.game;
    store.screen.value = 'setup';
    store.hud.value = [];
    store.round.value = null;
    store.minigame.value = null;
    store.freePlay.value = false;
    store.mapMode.value = false;
    store.setupEditName.value = -1;
    g.prompts.clear();
    g.timeScale = 1;
    g.loop.speed = 1;
    for (let s = 0; s < MAX_SLOTS; s++) {
      g.input.bind(s, { kind: 'none' });
      g.input.setCpu(s, null);
    }
    g.audio.playMusic('title');
    uiActions.setupName = ((i: number, name: string) => {
      const ui = store.setup.value;
      if (!ui || !this.mine(i)) return;
      store.setup.value = {
        ...ui,
        slots: ui.slots.map((sl, k) => (k === i ? { ...sl, name: name.slice(0, 12) } : sl)),
      };
    }) as never;
    uiActions.setupNameDone = ((i: number) => {
      const sl = store.setup.value?.slots[i];
      if (sl && this.mine(i)) g.net?.toHost({ t: 'setName', slot: i, name: sl.name });
      if (store.setupEditName.value === i) store.setupEditName.value = -1;
    }) as never;
  }

  exit(): void {
    delete uiActions.setupName;
    delete uiActions.setupNameDone;
    store.setupEditName.value = -1;
  }

  /** a slot played by one of this computer's devices */
  private mine(i: number): boolean {
    const sl = store.setup.value?.slots[i];
    return !!sl && sl.control === 'human' && sl.peer === store.net.value?.myId;
  }

  fixedUpdate(): void {
    const g = this.game;
    const ui = store.setup.value;
    if (!ui || store.setupEditName.value >= 0 || store.netLeave.value) return;
    // C on a keyboard: type the name of the card that keyboard plays
    for (const { device, input } of g.input.deviceInputs(true)) {
      if (!input.c.pressed || device.kind !== 'kb') continue;
      const key = `kb${device.layout}`;
      const i = ui.slots.findIndex((sl, k) => k < ui.count && this.mine(k) && sl.dev === key);
      if (i >= 0) {
        store.setupEditName.value = i;
        g.audio.play('select');
      }
    }
  }

  frameUpdate(): void {}
}
