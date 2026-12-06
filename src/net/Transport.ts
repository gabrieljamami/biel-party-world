/**
 * A star of reliable, ordered message channels: the host accepts guests, a guest talks to the host.
 * Implementations: PeerTransport (WebRTC data channels, public PeerJS signalling server) and
 * LocalTransport (BroadcastChannel between tabs of one browser: dev and tests).
 */
export interface Transport {
  /** this end's id (the host's id is derived from the room code) */
  readonly selfId: string;
  /** the room host's id (a host's own id on the host) */
  readonly hostId: string;
  send(to: string, data: string): void;
  /** a channel to `peer` is open (host: a guest arrived; guest: the host answered) */
  onOpen: ((peer: string) => void) | null;
  onData: ((peer: string, data: string) => void) | null;
  onClose: ((peer: string) => void) | null;
  /** drop one peer (host) */
  kick(peer: string): void;
  close(): void;
}

export interface TransportFactory {
  /** register as the room's host; rejects when the code is taken or the server is unreachable */
  host(code: string): Promise<Transport>;
  /** connect to a room's host; resolves once the channel is open */
  join(code: string): Promise<Transport>;
}

/** 5 letters/digits without look-alikes (0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newRoomCode(): string {
  const v = crypto.getRandomValues(new Uint32Array(5));
  return Array.from(v, (x) => ALPHABET[x % ALPHABET.length]).join('');
}

export function normaliseCode(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5);
}

export const isRoomCode = (s: string) => s.length === 5 && [...s].every((c) => ALPHABET.includes(c));

export function randomId(prefix: string): string {
  const v = crypto.getRandomValues(new Uint32Array(2));
  return `${prefix}${v[0]!.toString(36)}${v[1]!.toString(36)}`;
}
