/**
 * One online room, seen from this browser (host or guest): handshake, heartbeat / ping, peer list,
 * remote device input (host) and the ordered follower queue (guest). Game glue lives in online.ts.
 */
import {
  BUILD_ID,
  PROTOCOL,
  isFollowMsg,
  type FollowMsg,
  type GuestMsg,
  type HostMsg,
  type PeerInfo,
} from './protocol';
import type { RawDevice } from './inputPack';
import type { Transport, TransportFactory } from './Transport';

const PING_MS = 1000;
const DROP_MS = 6000;

export interface RemoteDevice {
  peer: string;
  /** guest number */
  n: number;
  /** guest-local device key */
  dev: string;
}

/** Host side: latest raw state of every guest device, plus presses not yet sampled. */
export class RemoteInputs {
  private state = new Map<string, RawDevice & { peer: string; n: number }>();
  private hits = new Map<string, number>();

  static key(peer: string, dev: string): string {
    return `${peer}|${dev}`;
  }

  update(peer: string, n: number, d: RawDevice): void {
    const key = RemoteInputs.key(peer, d.k);
    this.state.set(key, { ...d, peer, n });
    if (d.hit) this.hits.set(key, (this.hits.get(key) ?? 0) | d.hit);
  }

  removePeer(peer: string): void {
    for (const k of [...this.state.keys()]) if (k.startsWith(`${peer}|`)) this.state.delete(k);
    for (const k of [...this.hits.keys()]) if (k.startsWith(`${peer}|`)) this.hits.delete(k);
  }

  get(peer: string, dev: string): RawDevice | undefined {
    return this.state.get(RemoteInputs.key(peer, dev));
  }

  devices(): RemoteDevice[] {
    return [...this.state.values()].map((d) => ({ peer: d.peer, n: d.n, dev: d.k }));
  }

  /** presses since the last sample (cleared): read once per fixed tick */
  takeHits(): Map<string, number> {
    const h = this.hits;
    this.hits = new Map();
    return h;
  }
}

/** Ordered host → follower messages, consumed by whichever follower state is active. */
export class FollowQueue {
  private q: FollowMsg[] = [];
  private waiter: ((m: FollowMsg) => void) | null = null;

  push(m: FollowMsg): void {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w(m);
    } else this.q.push(m);
  }

  peek(): FollowMsg | undefined {
    return this.q[0];
  }

  shift(): FollowMsg | undefined {
    return this.q.shift();
  }

  get length(): number {
    return this.q.length;
  }

  /** number of queued frames (minigame catch-up) */
  frames(): number {
    let n = 0;
    for (const m of this.q) if (m.t === 'f') n++;
    return n;
  }

  next(): Promise<FollowMsg> {
    const m = this.q.shift();
    if (m) return Promise.resolve(m);
    return new Promise((resolve) => (this.waiter = resolve));
  }

  clear(): void {
    this.q = [];
    this.waiter = null;
  }
}

interface PeerState {
  n: number;
  ping: number;
  seen: number;
  welcomed: boolean;
}

export type NetRole = 'host' | 'guest';

export class NetSession {
  readonly peers = new Map<string, PeerState>();
  readonly remote = new RemoteInputs();
  readonly follow = new FollowQueue();
  /** guest: my guest number (from the welcome) */
  myN = 0;
  hostPing = 0;
  private hostSeen = 0;
  private timer: ReturnType<typeof setInterval>;
  private nextN = 1;
  closed = false;

  /** host: a guest message (input is handled here) */
  onGuest: ((peer: string, m: GuestMsg) => void) | null = null;
  /** host: a guest joined / left */
  onPeerJoin: ((peer: string, n: number) => void) | null = null;
  onPeerLeave: ((peer: string, n: number) => void) | null = null;
  /** guest: a non-follower host message (ui, view, lobby, match, peers …) */
  onHost: ((m: HostMsg) => void) | null = null;
  /** the room is over for this browser (host gone, kicked, closed) */
  onEnd: ((reason: string) => void) | null = null;
  /** peer list / pings changed */
  onPeers: (() => void) | null = null;
  /** host: may a new guest join now */
  accepting: () => boolean = () => true;

  private constructor(
    readonly role: NetRole,
    readonly code: string,
    private t: Transport,
    private hostId: string,
  ) {
    t.onData = (peer, data) => this.receive(peer, data);
    t.onClose = (peer) => this.lost(peer);
    t.onOpen = (peer) => {
      if (role === 'host') this.peers.set(peer, { n: 0, ping: 0, seen: performance.now(), welcomed: false });
    };
    this.hostSeen = performance.now();
    this.timer = setInterval(() => this.heartbeat(), PING_MS);
  }

  static async host(f: TransportFactory, code: string): Promise<NetSession> {
    const t = await f.host(code);
    return new NetSession('host', code, t, t.selfId);
  }

  /** resolves after the host's welcome; rejects with 'version' / 'full' / 'notfound' … */
  static async join(f: TransportFactory, code: string): Promise<NetSession> {
    const t = await f.join(code);
    const s = new NetSession('guest', code, t, t.hostId);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        s.close();
        reject(new Error('notfound'));
      }, 8000);
      s.onHostHandshake = (m) => {
        clearTimeout(timer);
        if (m.t === 'welcome') {
          s.myN = m.n;
          resolve(s);
        } else {
          s.close(false);
          reject(new Error(m.reason));
        }
      };
      s.toHost({ t: 'hello', build: BUILD_ID, protocol: PROTOCOL });
    });
  }

  private onHostHandshake: ((m: Extract<HostMsg, { t: 'welcome' | 'reject' }>) => void) | null = null;

  get selfId(): string {
    return this.t.selfId;
  }

  get isHost(): boolean {
    return this.role === 'host';
  }

  /** guests that finished the handshake */
  guests(): string[] {
    return [...this.peers.entries()].filter(([, p]) => p.welcomed).map(([id]) => id);
  }

  peerN(peer: string): number {
    return this.peers.get(peer)?.n ?? 0;
  }

  peerList(): PeerInfo[] {
    return [...this.peers.entries()]
      .filter(([, p]) => p.welcomed)
      .map(([id, p]) => ({ id, n: p.n, ping: Math.round(p.ping) }));
  }

  // ------------------------------------------------------------------ send

  broadcast(m: HostMsg): void {
    if (this.closed) return;
    const data = JSON.stringify(m);
    for (const id of this.guests()) this.t.send(id, data);
  }

  sendTo(peer: string, m: HostMsg): void {
    if (!this.closed) this.t.send(peer, JSON.stringify(m));
  }

  toHost(m: GuestMsg): void {
    if (!this.closed) this.t.send(this.hostId, JSON.stringify(m));
  }

  // ------------------------------------------------------------------ receive

  private receive(peer: string, data: string): void {
    let m: HostMsg | GuestMsg;
    try {
      m = JSON.parse(data) as HostMsg | GuestMsg;
    } catch {
      return;
    }
    if (this.role === 'host') this.fromGuest(peer, m as GuestMsg);
    else this.fromHost(m as HostMsg);
  }

  private fromGuest(peer: string, m: GuestMsg): void {
    const p = this.peers.get(peer);
    if (!p) return;
    p.seen = performance.now();
    if (m.t === 'hello') {
      if (m.build !== BUILD_ID || m.protocol !== PROTOCOL) {
        this.sendTo(peer, { t: 'reject', reason: 'version' });
        setTimeout(() => this.t.kick(peer), 500);
        this.peers.delete(peer);
        return;
      }
      const full = this.guests().length >= 7;
      if (full || !this.accepting()) {
        this.sendTo(peer, { t: 'reject', reason: full ? 'full' : 'busy' });
        setTimeout(() => this.t.kick(peer), 500);
        this.peers.delete(peer);
        return;
      }
      p.n = this.nextN++;
      p.welcomed = true;
      this.sendTo(peer, { t: 'welcome', n: p.n, build: BUILD_ID, protocol: PROTOCOL });
      this.onPeerJoin?.(peer, p.n);
      this.sendPeers();
      return;
    }
    if (!p.welcomed) return;
    if (m.t === 'pong') p.ping = performance.now() - m.at;
    else if (m.t === 'in') for (const d of m.d) this.remote.update(peer, p.n, d);
    else if (m.t === 'bye') this.lost(peer);
    else this.onGuest?.(peer, m);
  }

  private fromHost(m: HostMsg): void {
    this.hostSeen = performance.now();
    if (m.t === 'welcome' || m.t === 'reject') {
      this.onHostHandshake?.(m);
      this.onHostHandshake = null;
      return;
    }
    if (m.t === 'ping') {
      this.toHost({ t: 'pong', at: m.at });
      return;
    }
    if (m.t === 'bye') {
      this.end(m.reason);
      return;
    }
    if (isFollowMsg(m)) this.follow.push(m);
    else this.onHost?.(m);
  }

  private sendPeers(): void {
    this.broadcast({ t: 'peers', peers: this.peerList() });
    this.onPeers?.();
  }

  private lost(peer: string): void {
    if (this.role === 'guest') {
      this.end('hostLeft');
      return;
    }
    const p = this.peers.get(peer);
    if (!p) return;
    this.peers.delete(peer);
    this.remote.removePeer(peer);
    this.t.kick(peer);
    if (p.welcomed) {
      this.onPeerLeave?.(peer, p.n);
      this.sendPeers();
    }
  }

  private heartbeat(): void {
    if (this.closed) return;
    const now = performance.now();
    if (this.role === 'host') {
      for (const [id, p] of [...this.peers]) if (now - p.seen > DROP_MS) this.lost(id);
      this.broadcast({ t: 'ping', at: now });
      this.sendPeers();
    } else if (now - this.hostSeen > DROP_MS) this.end('hostLeft');
  }

  private end(reason: string): void {
    if (this.closed) return;
    this.close(false);
    this.onEnd?.(reason);
  }

  /** leave the room (tells the others) */
  close(say = true): void {
    if (this.closed) return;
    if (say) {
      if (this.role === 'host') this.broadcast({ t: 'bye', reason: 'hostLeft' });
      else this.toHost({ t: 'bye' });
    }
    this.closed = true;
    clearInterval(this.timer);
    this.follow.clear();
    // let the goodbye leave before the channels close
    setTimeout(() => this.t.close(), say ? 200 : 0);
  }
}
