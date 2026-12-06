/**
 * Game glue for an online room (see protocol.ts): host-side UI mirroring and guest message routing,
 * guest-side input upload and mirrored UI. One instance per room, on `game.net`.
 */
import { effect } from '@preact/signals';
import type { Game } from '../core/Game';
import { store, showToast, type Menu, type MinigameUi } from '../ui/store';
import { NetSession } from './NetSession';
import { localTransport } from './LocalTransport';
import { peerTransport } from './PeerTransport';
import { newRoomCode, type TransportFactory } from './Transport';
import { pressedBits, rawFromInput, type RawDevice } from './inputPack';
import type { GuestMsg, HostMsg, ViewMsg } from './protocol';

const REASONS: Record<string, string> = {
  hostLeft: 'O anfitrião fechou a sala.',
  version: 'Versão diferente do jogo: recarreguem a página (Ctrl+F5) e tentem de novo.',
  full: 'A sala está cheia.',
  busy: 'A partida já começou: espere voltarem para a tela de montar a festa.',
  notfound: 'Sala não encontrada. Confira o código.',
  taken: 'Não foi possível criar a sala, tente de novo.',
  server: 'Sem conexão com o servidor de salas. Verifique a internet.',
  rtc: 'Não foi possível conectar ao anfitrião (rede bloqueada?).',
  left: 'Você saiu da sala.',
};
export const netReason = (r: string) => REASONS[r] ?? `Conexão perdida (${r}).`;

function transport(game: Game): TransportFactory {
  return game.params.net === 'local' ? localTransport : peerTransport;
}

/** the menu without its callbacks (what guests display) */
function menuData(m: Menu): Omit<Menu, 'onPick'> {
  const { id, slot, title, text, options, selected, style, canCancel, columns } = m;
  return JSON.parse(
    JSON.stringify({ id, slot, title, text, options, selected, style, canCancel, columns }),
  ) as Omit<Menu, 'onPick'>;
}

/** minigame UI fields each computer computes itself */
const LOCAL_MG = ['scores', 'timer', 'loading'] as const;

export class Online {
  private stops: (() => void)[] = [];
  private lastUi = new Map<string, string>();
  private lastSent = new Map<string, string>();
  private refresh = 0;

  // host hooks, set by the active state
  onPeerLeave: ((peer: string, n: number) => void) | null = null;
  onSetName: ((peer: string, slot: number, name: string) => void) | null = null;
  onMinigame: ((peer: string, m: Extract<GuestMsg, { t: 'mgLoaded' | 'mgHash' }>) => void) | null = null;
  onNeedBoard: ((peer: string) => void) | null = null;
  /** host: may a new guest join now (only while the party is being set up) */
  accepting: () => boolean = () => true;
  // guest hooks
  onView: ((v: ViewMsg) => void) | null = null;

  private constructor(
    readonly game: Game,
    readonly s: NetSession,
    readonly selfId: string,
  ) {
    s.onEnd = (reason) => this.ended(reason);
    s.onPeers = () => this.syncNetUi();
    if (s.isHost) this.setupHost();
    else this.setupGuest();
  }

  get isHost(): boolean {
    return this.s.isHost;
  }

  get code(): string {
    return this.s.code;
  }

  /** create a room (optionally with a fixed code: tests) */
  static async host(game: Game, code = newRoomCode()): Promise<Online> {
    store.net.value = { role: 'host', code: '', status: 'connecting', peers: [], myN: 0, myId: '', link: '' };
    try {
      const s = await NetSession.host(transport(game), code);
      return new Online(game, s, 'host');
    } catch (e) {
      store.net.value = null;
      throw e;
    }
  }

  static async join(game: Game, code: string): Promise<Online> {
    store.net.value = { role: 'guest', code, status: 'connecting', peers: [], myN: 0, myId: '', link: '' };
    try {
      const s = await NetSession.join(transport(game), code);
      return new Online(game, s, s.selfId);
    } catch (e) {
      store.net.value = null;
      throw e;
    }
  }

  private syncNetUi(): void {
    const s = this.s;
    if (s.closed) return;
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set('room', s.code);
    if (this.game.params.net === 'local') url.searchParams.set('net', 'local');
    store.net.value = {
      role: s.role,
      code: s.code,
      status: 'open',
      peers: s.isHost ? s.peerList() : (store.net.value?.peers ?? []),
      myN: s.myN,
      myId: this.selfId,
      link: url.toString(),
    };
  }

  // ------------------------------------------------------------------ host

  private setupHost(): void {
    const g = this.game;
    const s = this.s;
    g.input.remote = s.remote;
    s.accepting = () => this.accepting();
    s.onPeerJoin = (peer, n) => {
      this.sendAllUi(peer);
      showToast(`Jogador online ${n} entrou na sala`);
      g.audio.play('select');
    };
    s.onPeerLeave = (peer, n) => {
      showToast(`Jogador online ${n} saiu da sala`);
      this.onPeerLeave?.(peer, n);
    };
    s.onGuest = (peer, m) => this.fromGuest(peer, m);
    const mirror = (key: string, get: () => unknown) =>
      this.stops.push(
        effect(() => {
          const v = get();
          const json = JSON.stringify(v ?? null);
          if (this.lastUi.get(key) === json) return;
          this.lastUi.set(key, json);
          s.broadcast({ t: 'ui', key, value: v ?? null });
        }),
      );
    mirror('setup', () => store.setup.value);
    mirror('menu', () => {
      const m = store.menu.value;
      return m && !m.remote ? menuData(m) : null;
    });
    mirror('hint', () => store.hint.value);
    mirror('mapMode', () => store.mapMode.value);
    mirror('minigame', () => {
      const mg = store.minigame.value;
      if (!mg) return null;
      const out: Partial<MinigameUi> = { ...mg };
      for (const k of LOCAL_MG) delete out[k];
      return out;
    });
    this.syncNetUi();
  }

  /** a new guest gets the current mirrored UI */
  private sendAllUi(peer: string): void {
    for (const [key, json] of this.lastUi)
      this.s.sendTo(peer, { t: 'ui', key, value: JSON.parse(json) as unknown });
  }

  /** slot played by a device of `peer` */
  ownsSlot(peer: string, slot: number): boolean {
    if (slot < 0) return false;
    const d = this.game.input.device(slot);
    return d.kind === 'remote' && d.peer === peer;
  }

  private fromGuest(peer: string, m: GuestMsg): void {
    const g = this.game;
    switch (m.t) {
      case 'menuPick': {
        const menu = store.menu.value;
        if (menu && menu.id === m.id && this.ownsSlot(peer, menu.slot)) g.nav.pick(menu, m.i);
        break;
      }
      case 'menuHover': {
        const menu = store.menu.value;
        if (
          menu &&
          menu.id === m.id &&
          this.ownsSlot(peer, menu.slot) &&
          menu.selected !== m.i &&
          !menu.options[m.i]?.disabled
        ) {
          store.menu.value = { ...menu, selected: m.i };
          menu.onMove?.(m.i);
        }
        break;
      }
      case 'setName':
        this.onSetName?.(peer, m.slot, m.name);
        break;
      case 'mgLoaded':
      case 'mgHash':
        this.onMinigame?.(peer, m);
        break;
      case 'needBoard':
        this.onNeedBoard?.(peer);
        break;
      default:
        break;
    }
  }

  broadcast(m: HostMsg): void {
    if (this.isHost) this.s.broadcast(m);
  }

  // ------------------------------------------------------------------ guest

  private setupGuest(): void {
    const s = this.s;
    s.onHost = (m) => this.fromHost(m);
    this.syncNetUi();
  }

  private fromHost(m: HostMsg): void {
    const g = this.game;
    switch (m.t) {
      case 'peers':
        if (store.net.value) store.net.value = { ...store.net.value, peers: m.peers };
        break;
      case 'ui':
        this.applyUi(m.key, m.value);
        break;
      case 'view':
        this.onView?.(m.v);
        break;
      case 'lobby':
        this.s.follow.clear();
        g.goto(g.make('Lobby'));
        break;
      case 'match':
        this.s.follow.clear();
        g.goto(
          g.make('Board', {
            cfg: m.cfg,
            devices: m.cfg.players.map(() => ({ kind: 'none' })),
            follower: true,
            ...(m.freePlay ? { freePlay: true } : {}),
          }),
        );
        break;
      default:
        break;
    }
  }

  private applyUi(key: string, value: unknown): void {
    const g = this.game;
    if (key === 'setup') store.setup.value = value as typeof store.setup.value;
    else if (key === 'hint') store.hint.value = value as string | null;
    else if (key === 'mapMode') store.mapMode.value = !!value;
    else if (key === 'menu') {
      const prev = store.menu.value;
      if (prev && !prev.remote) return; // a local menu (leave dialog …) stays
      if (!value) {
        store.menu.value = null;
        return;
      }
      const m = value as Menu;
      if (prev && prev.id === m.id && prev.selected !== m.selected) g.audio.play('blip');
      store.menu.value = { ...m, remote: true, onPick: () => {} };
    } else if (key === 'minigame') {
      const prev = store.minigame.value;
      if (!value) {
        store.minigame.value = null;
        return;
      }
      const mg = value as MinigameUi;
      store.minigame.value = {
        ...mg,
        scores: prev?.scores ?? [],
        timer: prev?.timer ?? -1,
        loading: prev?.loading ?? 0,
      };
    }
  }

  /** guest, once per fixed tick after input.sample: upload this computer's devices */
  sendInput(): void {
    if (this.isHost || this.s.closed) return;
    const muted = store.netLeave.value || store.setupEditName.value >= 0;
    const out: RawDevice[] = [];
    const full = this.refresh-- <= 0;
    if (full) this.refresh = 30;
    for (const { key, input } of this.game.input.localDevices()) {
      const raw = muted
        ? { k: key, x: 0, y: 0, down: 0, hit: 0 }
        : rawFromInput(key, input, pressedBits(input) & 7);
      const sig = `${raw.x},${raw.y},${raw.down}`;
      if (raw.hit || full || this.lastSent.get(key) !== sig) {
        out.push(raw);
        this.lastSent.set(key, sig);
      }
    }
    if (out.length) this.s.toHost({ t: 'in', d: out });
  }

  toHost(m: GuestMsg): void {
    if (!this.isHost) this.s.toHost(m);
  }

  // ------------------------------------------------------------------ end

  private ended(reason: string): void {
    const g = this.game;
    this.dispose();
    if (g.net === this) g.net = null;
    showToast(netReason(reason));
    g.goto(g.make('Title'));
  }

  /** leave / close the room */
  close(): void {
    this.s.close();
    this.dispose();
  }

  private dispose(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
    if (this.game.input.remote === this.s.remote) this.game.input.remote = null;
    store.net.value = null;
    store.netLeave.value = false;
    store.netStatus.value = null;
    if (this.game.net === this) this.game.net = null;
  }
}
