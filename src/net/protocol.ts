/**
 * Online play wire protocol. Host-authoritative star: every guest talks only to the host.
 * - Board: the host broadcasts each applied Command; followers re-apply it (deterministic rules).
 * - Minigames: the host broadcasts the final PlayerInput of every participant, every tick; followers
 *   step the same deterministic logic with them.
 * - UI: data-only store signals the host's driver writes are mirrored to guests.
 * Messages are JSON (numbers round-trip exactly).
 */
import type { Command, MatchConfig, MinigameFormat, MinigameResult } from '../board/types';
import type { RngState } from '../core/rng';
import type { PackedInput, RawDevice } from './inputPack';

export const PROTOCOL = 1;

/** host → guests: who is connected (shown in the lobby) */
export interface PeerInfo {
  id: string;
  /** guest number shown to players (1, 2, …), 0 = host */
  n: number;
  ping: number;
}

/** View-only board calls that do not come from the Director. */
export type ViewMsg =
  | { k: 'arrows'; from: string; options: string[] }
  | { k: 'highlight'; i: number }
  | { k: 'hideArrows' }
  | { k: 'shake' }
  | { k: 'skipIntro' }
  | { k: 'map'; on: boolean }
  | { k: 'pan'; x: number; y: number; dt: number };

export type HostMsg =
  | { t: 'welcome'; n: number; build: string; protocol: number }
  | { t: 'reject'; reason: string }
  | { t: 'peers'; peers: PeerInfo[] }
  | { t: 'ping'; at: number }
  /** mirrored UI signals (data only) */
  | { t: 'ui'; key: string; value: unknown }
  | { t: 'lobby' }
  | { t: 'match'; cfg: MatchConfig; freePlay: boolean }
  /** board command #seq, with the board hash after applying it */
  | { t: 'cmd'; seq: number; cmd: Command; hash: number; fast: boolean }
  /** a slot changes controller (guest left: its players become CPUs) */
  | { t: 'control'; seq: number; slot: number; hash: number }
  | { t: 'boardState'; seq: number; state: unknown }
  | { t: 'view'; v: ViewMsg }
  /** `picked`: chosen by the rules (the guest repeats the pick: it advances the board rng) */
  | {
      t: 'mgEnter';
      id: string;
      picked: boolean;
      format: MinigameFormat;
      teams: [number[], number[]];
      wager: number;
      play: number | null;
      rng: RngState;
    }
  | { t: 'seg'; kind: 'practice' | 'play' }
  | { t: 'segEnd'; kind: 'practice' | 'play' }
  /** inputs of the participants (minigame player order) for the next logic step */
  | { t: 'f'; i: PackedInput[] }
  | { t: 'cpu'; slot: number }
  | { t: 'resync'; state: unknown; rng: RngState }
  | { t: 'mgResult'; result: MinigameResult }
  | { t: 'mgExit' }
  | { t: 'bye'; reason: string };

export type GuestMsg =
  | { t: 'hello'; build: string; protocol: number }
  | { t: 'pong'; at: number }
  /** the guest's local devices (only those that changed, plus a periodic refresh) */
  | { t: 'in'; d: RawDevice[] }
  | { t: 'menuPick'; id: number; i: number }
  | { t: 'menuHover'; id: number; i: number }
  | { t: 'setName'; slot: number; name: string }
  | { t: 'needBoard' }
  | { t: 'mgLoaded' }
  | { t: 'mgHash'; step: number; h: number }
  | { t: 'bye' };

export type NetMsg = HostMsg | GuestMsg;

/** Follower-side messages that must be handled in order by the active game state. */
export type FollowMsg = Extract<
  HostMsg,
  {
    t:
      | 'cmd'
      | 'control'
      | 'boardState'
      | 'mgEnter'
      | 'seg'
      | 'segEnd'
      | 'f'
      | 'cpu'
      | 'resync'
      | 'mgResult'
      | 'mgExit';
  }
>;

const FOLLOW = new Set([
  'cmd',
  'control',
  'boardState',
  'mgEnter',
  'seg',
  'segEnd',
  'f',
  'cpu',
  'resync',
  'mgResult',
  'mgExit',
]);
export const isFollowMsg = (m: HostMsg): m is FollowMsg => FOLLOW.has(m.t);

/** Build id: a guest with another build is refused (the rules or minigames may differ). */
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
