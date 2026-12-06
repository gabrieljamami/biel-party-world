/**
 * Transport between tabs of one browser (BroadcastChannel): `?net=local`. No internet needed, so dev
 * and Playwright tests can run a host and guests side by side.
 */
import { randomId, type Transport, type TransportFactory } from './Transport';

type Wire =
  | { k: 'probe'; from: string }
  | { k: 'taken'; to: string }
  | { k: 'hello'; from: string }
  | { k: 'open'; from: string; to: string }
  | { k: 'data'; from: string; to: string; data: string }
  | { k: 'close'; from: string; to?: string };

class LocalEnd implements Transport {
  onOpen: ((peer: string) => void) | null = null;
  onData: ((peer: string, data: string) => void) | null = null;
  onClose: ((peer: string) => void) | null = null;
  private closed = false;
  readonly peers = new Set<string>();

  constructor(
    readonly selfId: string,
    readonly hostId: string,
    private ch: BroadcastChannel,
  ) {
    if (typeof addEventListener === 'function') addEventListener('pagehide', () => this.close());
  }

  post(w: Wire): void {
    if (!this.closed) this.ch.postMessage(w);
  }

  send(to: string, data: string): void {
    this.post({ k: 'data', from: this.selfId, to, data });
  }

  kick(peer: string): void {
    this.post({ k: 'close', from: this.selfId, to: peer });
    this.peers.delete(peer);
  }

  close(): void {
    if (this.closed) return;
    this.post({ k: 'close', from: this.selfId });
    this.closed = true;
    this.ch.close();
  }

  handle(w: Wire, host: boolean): void {
    if (this.closed) return;
    if (w.k === 'data' && w.to === this.selfId && this.peers.has(w.from)) this.onData?.(w.from, w.data);
    else if (w.k === 'close' && this.peers.has(w.from) && (!w.to || w.to === this.selfId)) {
      this.peers.delete(w.from);
      this.onClose?.(w.from);
    } else if (host && w.k === 'probe') this.post({ k: 'taken', to: w.from });
    else if (host && w.k === 'hello') {
      this.peers.add(w.from);
      this.post({ k: 'open', from: this.selfId, to: w.from });
      this.onOpen?.(w.from);
    }
  }
}

export const localTransport: TransportFactory = {
  host(code) {
    return new Promise((resolve, reject) => {
      const ch = new BroadcastChannel(`ilhas-festa-${code}`);
      const id = `host-${code}`;
      const end = new LocalEnd(id, id, ch);
      let taken = false;
      ch.onmessage = (e: MessageEvent<Wire>) => {
        if (e.data.k === 'taken' && e.data.to === id) taken = true;
        end.handle(e.data, true);
      };
      end.post({ k: 'probe', from: id });
      setTimeout(() => {
        if (taken) {
          end.close();
          reject(new Error('taken'));
        } else resolve(end);
      }, 150);
    });
  },
  join(code) {
    return new Promise((resolve, reject) => {
      const ch = new BroadcastChannel(`ilhas-festa-${code}`);
      const hostId = `host-${code}`;
      const end = new LocalEnd(randomId('guest-'), hostId, ch);
      const timer = setTimeout(() => {
        end.close();
        reject(new Error('notfound'));
      }, 3000);
      ch.onmessage = (e: MessageEvent<Wire>) => {
        const w = e.data;
        if (w.k === 'open' && w.to === end.selfId && w.from === hostId) {
          clearTimeout(timer);
          end.peers.add(hostId);
          resolve(end);
          return;
        }
        end.handle(w, false);
      };
      end.post({ k: 'hello', from: end.selfId });
    });
  },
};
