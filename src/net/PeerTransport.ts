/**
 * WebRTC data channels through PeerJS and its free public signalling server (0.peerjs.com): the
 * server only introduces the browsers; game traffic then goes browser to browser.
 * Friends behind strict NATs may need a TURN server: set VITE_TURN_URL / VITE_TURN_USER /
 * VITE_TURN_CRED at build time.
 */
import Peer, { type DataConnection, type PeerError } from 'peerjs';
import { randomId, type Transport, type TransportFactory } from './Transport';

const HOST_PREFIX = 'ilhas-festa-';

function iceServers(): RTCIceServer[] {
  const list: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const env = import.meta.env as Record<string, string | undefined>;
  if (env.VITE_TURN_URL)
    list.push({
      urls: env.VITE_TURN_URL.split(','),
      username: env.VITE_TURN_USER ?? '',
      credential: env.VITE_TURN_CRED ?? '',
    });
  return list;
}

/** PeerJS error → our reason codes (see online.ts) */
function reason(e: PeerError<string>): string {
  switch (e.type) {
    case 'unavailable-id':
      return 'taken';
    case 'peer-unavailable':
      return 'notfound';
    case 'browser-incompatible':
    case 'webrtc':
      return 'rtc';
    default:
      return 'server';
  }
}

class PeerEnd implements Transport {
  onOpen: ((peer: string) => void) | null = null;
  onData: ((peer: string, data: string) => void) | null = null;
  onClose: ((peer: string) => void) | null = null;
  readonly conns = new Map<string, DataConnection>();
  private closed = false;

  constructor(
    readonly peer: Peer,
    readonly selfId: string,
    readonly hostId: string,
  ) {}

  /** wire a connection; `opened` runs once its channel is open */
  wire(conn: DataConnection, opened: () => void): void {
    const id = conn.peer;
    conn.on('open', () => {
      this.conns.set(id, conn);
      opened();
    });
    conn.on('data', (d) => this.onData?.(id, String(d)));
    conn.on('close', () => this.drop(id, conn));
    conn.on('error', () => this.drop(id, conn));
  }

  private drop(id: string, conn: DataConnection): void {
    if (this.conns.get(id) !== conn) return;
    this.conns.delete(id);
    if (!this.closed) this.onClose?.(id);
  }

  send(to: string, data: string): void {
    const c = this.conns.get(to);
    if (c?.open) void c.send(data);
  }

  kick(peer: string): void {
    const c = this.conns.get(peer);
    this.conns.delete(peer);
    c?.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.peer.destroy();
  }
}

export const peerTransport: TransportFactory = {
  host(code) {
    const id = HOST_PREFIX + code;
    return new Promise((resolve, reject) => {
      const peer = new Peer(id, { config: { iceServers: iceServers() }, debug: 1 });
      const end = new PeerEnd(peer, id, id);
      let ready = false;
      peer.on('open', () => {
        ready = true;
        resolve(end);
      });
      peer.on('connection', (conn) => end.wire(conn, () => end.onOpen?.(conn.peer)));
      peer.on('error', (e) => {
        if (!ready) {
          peer.destroy();
          reject(new Error(reason(e)));
        }
      });
      // the signalling socket drops after idle periods: reconnect so new guests can still join
      peer.on('disconnected', () => {
        if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1000);
      });
    });
  },

  join(code) {
    const hostId = HOST_PREFIX + code;
    return new Promise((resolve, reject) => {
      const peer = new Peer(randomId('ilhas-g-'), { config: { iceServers: iceServers() }, debug: 1 });
      const end = new PeerEnd(peer, '', hostId);
      let done = false;
      const fail = (why: string) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        end.close();
        reject(new Error(why));
      };
      const timer = setTimeout(() => fail('notfound'), 20000);
      peer.on('open', (myId) => {
        (end as { selfId: string }).selfId = myId;
        const conn = peer.connect(hostId, { reliable: true, serialization: 'raw' });
        end.wire(conn, () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          // the channel is up: the signalling server is no longer needed
          peer.disconnect();
          resolve(end);
        });
      });
      peer.on('error', (e) => fail(reason(e)));
    });
  },
};
