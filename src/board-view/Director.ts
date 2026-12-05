/**
 * Director (TDD §12.1): plays rules events as async presentation beats. It never decides what
 * happened; it only reads positions from the board view. Fast-forward scales its time.
 */
import * as THREE from 'three';
import type { GameEvent, EventId, BoardState } from '../board/types';
import type { BoardScene } from './BoardScene';
import type { WorldPrompts } from '../ui/world/WorldPrompt';
import type { AudioBus } from '../core/AudioBus';
import { store, showBanner, clearBanner, showToast, patchHud } from '../ui/store';
import { ITEM_NAMES } from '../config/balance';
import { PLAYER_LOOKS } from '../config/palette';
import { cosmetic } from '../core/rng';
import { Ease } from '../core/tween';
import { formatLabel } from '../config/text';

const EVENT_NAMES: Record<EventId, string> = {
  lever_a: 'A Alavanca',
  cannon_launch: 'Tiro de Canhão!',
  bouncer_up: 'Trampolim!',
  pipe_tunnel: 'Túnel do Cano',
  bridge_toll: 'Pedágio da Ponte',
  crusher_block: 'Bloco Esmagador!',
  treasure_chest: 'Baús do Tesouro',
};

const LUCKY_TEXT = {
  coins5: 'Achou 5 moedas!',
  coins10: 'Achou 10 moedas!',
  item: 'Achou um item!',
  swap: 'Trocou de lugar!',
} as const;

const CHEST_TEXT = { coins10: '10 moedas!', coins1: '1 moeda…', bomb: 'Uma bomba!' } as const;

export interface DirectorHooks {
  /** full HUD sync from the rules state (end of a batch) */
  sync(): void;
  names: string[];
}

export class Director {
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  fast = false;
  /** slot the camera follows (null = leave the camera alone) */
  follow: number | null = null;
  private dieSpin = false;
  private dieProfile: number[] = [1, 2, 3, 4, 5, 6];
  private dieT = 0;
  private dieSlot = 0;
  /** die hover height (fixed while the player jumps into it) and its bump offset */
  private dieBaseY = 0;
  private dieBump = 0;
  private v = new THREE.Vector3();

  constructor(
    readonly bs: BoardScene,
    readonly prompts: WorldPrompts,
    readonly audio: AudioBus,
    readonly hooks: DirectorHooks,
  ) {}

  get busy(): boolean {
    return this.pending > 0;
  }

  /** Queue a batch; resolves when it has been fully presented. */
  enqueue(events: GameEvent[], state: BoardState): Promise<void> {
    this.pending++;
    this.queue = this.queue.then(async () => {
      for (const e of events) await this.handle(e, state);
      this.hooks.sync();
      this.bs.setPiles(state.coinPiles);
      this.pending--;
    });
    return this.queue;
  }

  private wait(s: number): Promise<void> {
    return this.bs.tweens.wait(s);
  }

  private name(slot: number): string {
    return this.hooks.names[slot] ?? `J${slot + 1}`;
  }

  private head(slot: number, up = 2.2): THREE.Vector3 {
    return this.bs.characters[slot]!.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, up, 0));
  }

  private async banner(text: string, sub?: string, seconds = 1.4, color?: string, big = false): Promise<void> {
    showBanner(text, sub, color, big);
    await this.wait(store.options.value.textSpeed === 'fast' ? seconds * 0.6 : seconds);
    clearBanner();
  }

  private hudDelta(slot: number, f: (h: (typeof store.hud.value)[number]) => Partial<(typeof store.hud.value)[number]>) {
    const h = store.hud.value.find((x) => x.slot === slot);
    if (h) patchHud(slot, f(h));
  }

  private standY(space: string): number {
    return this.bs.board.look.get(space).y - 0.07 + 0.13;
  }

  // ------------------------------------------------------------------ handlers

  private async handle(e: GameEvent, state: BoardState): Promise<void> {
    const bs = this.bs;
    switch (e.kind) {
      case 'turnOrder': {
        store.turnOrder.value = { rolls: e.rolls, order: e.order };
        this.audio.play('drum');
        await this.wait(3.2);
        store.turnOrder.value = null;
        return;
      }
      case 'roundStart': {
        store.round.value = { round: e.round, total: state.totalRounds };
        await this.banner(`Rodada ${e.round}`, e.lastRounds ? 'As 5 últimas rodadas!' : `de ${state.totalRounds}`, 1.5, undefined, true);
        return;
      }
      case 'turnStart': {
        store.hud.value = store.hud.value.map((h) => ({ ...h, active: h.slot === e.slot }));
        this.follow = e.slot;
        bs.cam.mode = 'follow';
        const look = PLAYER_LOOKS[bs.characters[e.slot]!.color];
        this.audio.play('select');
        await this.banner(`Vez de ${this.name(e.slot)}`, undefined, 1.1, look.ui);
        return;
      }
      case 'itemUsed': {
        this.audio.play('item');
        this.bs.characters[e.slot]!.play('happy', { once: true });
        this.prompts.float(ITEM_NAMES[e.item], this.head(e.slot), '#ffffff', 1.4);
        this.hudDelta(e.slot, (h) => {
          const items = h.items.slice();
          const i = items.indexOf(e.item);
          if (i >= 0) items.splice(i, 1);
          return { items };
        });
        await this.wait(1.0);
        return;
      }
      case 'rollStart': {
        this.dieProfile = e.profile;
        this.dieSlot = e.slot;
        this.dieSpin = true;
        this.dieBaseY = bs.characters[e.slot]!.root.position.y + 3.3;
        this.dieBump = 0;
        bs.die.setProfile(e.profile);
        bs.die.mesh.visible = true;
        bs.die.mesh.scale.setScalar(0.01);
        store.dieStrip.value = { slot: e.slot, faces: e.profile, highlight: null };
        await bs.tweens.run(0.25, (k) => bs.die.mesh.scale.setScalar(0.01 + k * 0.99), Ease.outBack);
        return;
      }
      case 'roll': {
        const v = bs.characters[e.slot]!;
        const root = v.root;
        const baseY = root.position.y;
        const peak = 1.55; // head reaches the die's underside
        // jump up…
        this.audio.play('jump');
        void v.play('jumpUp', { once: true });
        v.squash = 0.8;
        await bs.tweens.run(0.17, (k) => (root.position.y = baseY + peak * k), Ease.outQuad);
        // …bonk the die…
        this.dieSpin = false;
        this.audio.play('dieHit');
        this.audio.play('bonk');
        bs.cam.shake(0.12);
        const face = e.faces[0] ?? e.total;
        // turns the rolled face to the camera (a double-die total is printed on the front)
        bs.die.show(e.faces.length > 1 ? e.total : face);
        store.dieStrip.value = { slot: e.slot, faces: this.dieProfile, highlight: this.dieProfile.indexOf(face) };
        const bump = bs.tweens.run(0.22, (k) => {
          this.dieBump = Math.sin(k * Math.PI) * 0.45;
          bs.die.mesh.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.35);
        }, Ease.linear);
        // …and land
        await bs.tweens.run(0.2, (k) => (root.position.y = baseY + peak * (1 - k)), Ease.inQuad);
        root.position.y = baseY;
        v.squash = 0.72;
        this.audio.play('land');
        await bump;
        this.dieBump = 0;
        if (e.faces.length > 1) this.prompts.float(e.faces.join(' + '), this.head(e.slot, 4.2), '#ffffff', 1.2);
        if (e.bonus) this.prompts.float(`+${e.bonus}`, this.head(e.slot, 4.2), '#FFE14D', 1.2);
        await this.wait(0.55);
        await bs.tweens.run(0.2, (k) => bs.die.mesh.scale.setScalar(1 - k * 0.99), Ease.inQuad);
        bs.die.mesh.visible = false;
        store.dieStrip.value = null;
        if (e.total > 0) this.prompts.showCounter(v.root, e.total);
        else {
          this.prompts.float('0!', this.head(e.slot), '#ffffff');
          await this.wait(0.6);
        }
        return;
      }
      case 'hop': {
        bs.at[e.slot] = e.to;
        const to = bs.board.look.get(e.to).clone();
        to.y = this.standY(e.to);
        this.audio.play('hop', { pitch: 0.95 + cosmetic.next() * 0.1 });
        await bs.hop(e.slot, to, this.fast ? 0.18 : 0.36, 0.8);
        if (e.remaining > 0) this.prompts.showCounter(bs.characters[e.slot]!.root, e.remaining);
        else this.prompts.showCounter(null);
        return;
      }
      case 'coins': {
        if (e.delta === 0) return;
        const up = e.delta > 0;
        this.audio.play(up ? 'coin' : 'coinLoss');
        this.prompts.float(`${up ? '+' : '−'}${Math.abs(e.delta)}`, this.head(e.slot), up ? '#FFC83D' : '#FF6B5E');
        this.hudDelta(e.slot, (h) => ({ coins: Math.max(0, h.coins + e.delta) }));
        const v = bs.characters[e.slot]!;
        if (e.reason === 'blue' || e.reason === 'red') {
          void v.play(up ? 'happy' : 'sad', { once: true });
          await this.wait(0.9);
        } else await this.wait(0.45);
        return;
      }
      case 'dazed': {
        const v = bs.characters[e.slot]!;
        this.audio.play('boom');
        this.audio.play('hurt');
        bs.cam.shake(0.6);
        void v.play('dazed', { once: true, hold: true });
        if (e.lost > 0) {
          bs.coinBurst(v.root.position, e.lost, true);
          this.audio.play('coinLoss');
        }
        this.prompts.float(`Tonto! −${e.lost}`, this.head(e.slot), '#FF6B5E', 1.8);
        this.hudDelta(e.slot, (h) => ({ coins: Math.max(0, h.coins - e.lost) }));
        await this.wait(1.6);
        void v.play('idle');
        return;
      }
      case 'pileCollected': {
        this.audio.play('coin');
        this.prompts.float(`+${e.coins}`, this.head(e.slot), '#FFC83D');
        this.hudDelta(e.slot, (h) => ({ coins: h.coins + e.coins }));
        const piles = { ...state.coinPiles };
        delete piles[e.space];
        bs.setPiles(piles);
        await this.wait(0.5);
        return;
      }
      case 'starBought': {
        const v = bs.characters[e.slot]!;
        const prevDist = bs.cam.distance;
        await bs.tweens.run(0.6, (k) => (bs.cam.distance = prevDist + (13 - prevDist) * k));
        this.audio.play('star');
        void v.play('wave', { once: true });
        this.prompts.float('★ +1', this.head(e.slot, 2.6), '#FFC83D', 1.8);
        this.hudDelta(e.slot, (h) => ({ stars: h.stars + 1 }));
        await this.banner('Estrela!', `${this.name(e.slot)} comprou uma Estrela`, 1.8, '#C9952C', true);
        bs.cam.distance = prevDist;
        // relocation fly-over
        if (e.newStarSpace && e.newStarSpace !== e.space) {
          bs.hiddenStar = true;
          const target = bs.board.look.get(e.newStarSpace).clone();
          const focus = bs.cam.focus.clone();
          const mid = focus.clone().lerp(target, 0.5).add(new THREE.Vector3(0, 6, 0));
          const off = bs.cam.offset(bs.cam.distance).clone();
          if (!this.fast) {
            await bs.cam.cutscene(
              [focus.clone().add(off), mid.clone().add(off).add(new THREE.Vector3(0, 8, 0)), target.clone().add(off)],
              [focus, mid, target],
              1.6,
            );
          }
          bs.setStarSpace(e.newStarSpace);
          bs.hiddenStar = false;
          this.audio.play('item');
          showToast('A Estrela mudou de lugar!');
          await this.wait(1.0);
          bs.cam.mode = 'follow';
        }
        return;
      }
      case 'itemGained': {
        this.audio.play('item');
        this.prompts.float(ITEM_NAMES[e.item], this.head(e.slot), '#ffffff', 1.4);
        this.hudDelta(e.slot, (h) => ({ items: [...h.items, e.item] }));
        await this.wait(0.8);
        return;
      }
      case 'itemLost': {
        this.hudDelta(e.slot, (h) => {
          const items = h.items.slice();
          const i = items.indexOf(e.item);
          if (i >= 0) items.splice(i, 1);
          return { items };
        });
        return;
      }
      case 'teleport': {
        await this.teleport(e.slot, e.from, e.to, e.via);
        return;
      }
      case 'flag': {
        const lever = [...bs.board.landmarks.lever.values()][0];
        this.audio.play('door');
        if (lever) void bs.animateProp(lever, 'Lever', e.value ? 'Lever_On' : 'Lever_Off', true);
        await this.banner('Alavanca puxada!', 'O caminho na bifurcação mudou', 1.6);
        return;
      }
      case 'doorOpened': {
        const door = bs.board.landmarks.door.get(e.space);
        this.audio.play('door');
        showToast(`${this.name(e.slot)} usou uma Chave!`);
        if (door) {
          const y0 = door.position.y;
          await bs.tweens.run(0.6, (k) => (door.position.y = y0 - k * 3.2));
          void this.wait(2.5).then(() => bs.tweens.run(0.6, (k) => (door.position.y = y0 - (1 - k) * 3.2)));
        }
        return;
      }
      case 'landed': {
        void bs.flashDisc(e.space);
        bs.at[e.slot] = e.space;
        this.prompts.showCounter(null);
        if (e.mark) patchHud(e.slot, { mark: e.mark });
        await this.wait(0.15);
        return;
      }
      case 'lucky': {
        this.audio.play('item');
        await this.banner('Casa da sorte!', LUCKY_TEXT[e.outcome], 1.4, '#3DBE5A');
        return;
      }
      case 'chance': {
        this.audio.play('drum');
        const text =
          e.outcome === 'swapCoins'
            ? `${this.name(e.a)} e ${this.name(e.b)} trocam moedas!`
            : e.outcome === 'swapStars'
              ? `${this.name(e.a)} e ${this.name(e.b)} trocam estrelas!`
              : `${this.name(e.a)} dá ${e.amount} moedas para ${this.name(e.b)}!`;
        await this.banner('Hora do acaso!', text, 2.4, '#B92B3B', true);
        return;
      }
      case 'eventStart': {
        this.audio.play('blip');
        await this.banner(EVENT_NAMES[e.event], undefined, 1.0, '#3DBE5A');
        if (e.event === 'cannon_launch') {
          const c = bs.board.landmarks.cannon.get(e.space);
          if (c) await bs.tweens.run(0.3, (k) => c.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.2), Ease.linear);
        }
        if (e.event === 'bouncer_up') {
          const b = bs.board.landmarks.bouncer.get(e.space);
          if (b) void bs.animateProp(b, 'Bouncer', 'Bouncer_Bounce', true).then(() => bs.animateProp(b, 'Bouncer', 'Bouncer_Idle', false));
        }
        return;
      }
      case 'toll': {
        const crab = [...bs.board.landmarks.crab.values()][0];
        if (crab) void bs.animateProp(crab, 'Crab', e.paid ? 'Yes' : 'No', true).then(() => bs.animateProp(crab, 'Crab', 'Idle', false));
        this.audio.play(e.paid ? 'coin' : 'back');
        showToast(e.paid ? `${this.name(e.slot)} pagou o pedágio` : `${this.name(e.slot)} teve que voltar!`);
        await this.wait(0.9);
        return;
      }
      case 'crusher': {
        const c = bs.board.landmarks.crusher.get(e.space);
        if (c) {
          void bs.animateProp(c.enemy, 'Enemy', 'Bite_InPlace', true).then(() => bs.animateProp(c.enemy, 'Enemy', 'Idle', false));
          await this.wait(0.4);
          await bs.tweens.run(0.15, (k) => (c.block.position.y = c.restY - k * 1.5), Ease.inQuad);
          bs.cam.shake(0.8);
          this.audio.play('boom');
          await this.wait(0.35);
          await bs.tweens.run(0.6, (k) => (c.block.position.y = c.restY - 1.5 + k * 1.5));
        }
        if (!e.victims.length) showToast('Errou!');
        return;
      }
      case 'chestOpened': {
        const chest = [...bs.board.landmarks.chest.values()][0];
        this.audio.play('chest');
        if (chest) void bs.animateProp(chest, 'Chest', 'Chest_Open', true);
        const got = e.contents[e.pick]!;
        await this.banner('Baú aberto!', CHEST_TEXT[got], 1.6, '#C9952C');
        if (chest) void bs.animateProp(chest, 'Chest', 'Chest_Close', true);
        return;
      }
      case 'duelSet': {
        this.audio.play('drum');
        await this.banner('Duelo!', `${this.name(e.slot)} x ${this.name(e.target)} — ${e.wager} moedas em jogo`, 2.0, '#7A3FB8', true);
        return;
      }
      case 'turnEnd': {
        this.prompts.showCounter(null);
        await bs.settle(bs.at[e.slot]!);
        await this.wait(0.35);
        return;
      }
      case 'roundEnd': {
        e.marks.forEach((m, slot) => patchHud(slot, { mark: m }));
        const label = formatLabel(e.format, e.teams);
        this.audio.play('whoosh');
        await this.banner('Hora do minigame!', label, 1.8, '#2F8CF0', true);
        return;
      }
      case 'payout':
      case 'bonusStar':
      case 'gameOver':
        return;
    }
  }

  private async teleport(slot: number, from: string, to: string, via: string): Promise<void> {
    const bs = this.bs;
    const v = bs.characters[slot]!;
    bs.at[slot] = to;
    const a = v.root.position.clone();
    const b = bs.slotOffset(to, slot);
    if (via === 'cannon' || via === 'pipe' || via === 'bouncer') {
      this.audio.play(via === 'cannon' ? 'boom' : via === 'bouncer' ? 'bounce' : 'whoosh');
      if (via === 'cannon') bs.cam.shake(0.5);
      const peak = via === 'pipe' ? 4 : via === 'bouncer' ? 12 : 9;
      const mid = a.clone().lerp(b, 0.5);
      mid.y = Math.max(a.y, b.y) + peak;
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      if (via === 'pipe') await bs.tweens.run(0.3, (k) => v.root.scale.setScalar(1 - k * 0.9));
      void v.play('jumpAir');
      v.setYaw(Math.atan2(b.x - a.x, b.z - a.z));
      const dur = this.fast ? 0.6 : 1.4;
      await bs.tweens.run(dur, (k) => curve.getPointAt(k, v.root.position), Ease.inOutQuad);
      if (via === 'pipe') await bs.tweens.run(0.3, (k) => v.root.scale.setScalar(0.1 + k * 0.9));
      v.root.scale.setScalar(1);
      v.squash = 0.7;
      void v.play('jumpLand', { once: true });
      this.audio.play('hop');
    } else {
      this.audio.play('whoosh');
      await bs.tweens.run(0.3, (k) => v.root.scale.setScalar(Math.max(0.01, 1 - k)), Ease.inQuad);
      v.root.position.copy(b);
      this.follow = slot;
      await this.wait(0.25);
      await bs.tweens.run(0.35, (k) => v.root.scale.setScalar(Math.max(0.01, k)), Ease.outBack);
    }
    void from;
  }

  // ------------------------------------------------------------------ frame

  frameUpdate(dt: number): void {
    const bs = this.bs;
    if (this.follow !== null && bs.cam.mode === 'follow') {
      this.v.copy(bs.characters[this.follow]!.root.position);
      bs.cam.setTarget(this.v);
    }
    if (bs.die.mesh.visible) {
      const head = bs.characters[this.dieSlot]!.root.position;
      bs.die.mesh.position.set(head.x, this.dieBaseY + this.dieBump + Math.sin(performance.now() / 300) * 0.08, head.z);
      if (this.dieSpin) {
        this.dieT += dt;
        bs.die.mesh.rotation.x += dt * 9;
        bs.die.mesh.rotation.y += dt * 7;
        if (this.dieT > 0.09) {
          // the strip lights 1, 2, 3 … 6 in order while the die tumbles (the faces themselves never change)
          this.dieT = 0;
          const s = store.dieStrip.value;
          if (s) store.dieStrip.value = { ...s, highlight: s.highlight === null ? 0 : (s.highlight + 1) % this.dieProfile.length };
          this.audio.play('tick', { volume: 0.5 });
        }
      }
    }
  }

  reset(): void {
    this.dieSpin = false;
    this.bs.die.mesh.visible = false;
    this.prompts.showCounter(null);
  }
}
