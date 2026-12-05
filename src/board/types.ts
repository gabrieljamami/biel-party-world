/** Board rules types (TDD §7.1). Pure TS: no three.js, no DOM. Everything JSON-serialisable. */
import type { RngState } from '../core/rng';
import type { ItemId } from '../config/balance';
import type { ColorId } from '../config/palette';
import type { CharacterId } from '../config/characters';

export type { ItemId, ColorId };

export type SpaceType =
  | 'blue'
  | 'red'
  | 'event'
  | 'lucky'
  | 'item'
  | 'chance'
  | 'duel'
  | 'hazard'
  | 'passing:star'
  | 'passing:shop'
  | 'passing:door';

export type ZoneId = 'meadow' | 'mesa' | 'castle' | 'sky';

export type EventId =
  | 'lever_a'
  | 'cannon_launch'
  | 'bouncer_up'
  | 'pipe_tunnel'
  | 'bridge_toll'
  | 'crusher_block'
  | 'treasure_chest';

export interface SpaceDef {
  id: string;
  type: SpaceType;
  cell: [number, number, number];
  next: string[];
  event?: EventId;
  /** next id → flag that must be true ('flag') or false ('!flag') to use that edge */
  edgeFlags?: Record<string, string>;
  zone: ZoneId;
}

export interface IslandDef {
  zone: ZoneId;
  top: 'grass' | 'dirt';
  /** top layer y index (default 0) */
  y?: number;
  height: number;
  cells: string[];
  holes?: string[];
  dirtTop?: string[];
}

export interface PropDef {
  asset: string;
  pos: [number, number, number];
  rotY?: number;
  scale?: number;
  keepPivot?: boolean;
}

export interface BoardDef {
  id: string;
  name: string;
  gridSize: number;
  islands: IslandDef[];
  terrain?: { asset: string; cell: [number, number, number]; rotY?: number }[];
  props: PropDef[];
  bridges?: [string, string][];
  spaces: SpaceDef[];
  links: Record<string, [string, string]>;
  starSpots: string[];
  startSpace: string;
  cameraBounds: { min: [number, number, number]; max: [number, number, number] };
}

export type Difficulty = 'easy' | 'normal' | 'hard';
export type ColorMark = 'blue' | 'red' | 'green';
export type MinigameFormat = 'ffa' | '1v3' | '2v2' | 'duel';

export interface PlayerStats {
  minigameCoins: number;
  maxCoins: number;
  eventLandings: number;
  spacesMoved: number;
  starsBought: number;
  minigameWins: number;
}

export interface PlayerStatus {
  thunderBonus: number;
  doubleDie: boolean;
  usedItem: boolean;
  prevSpace: string | null;
}

export interface PlayerState {
  slot: number;
  name: string;
  color: ColorId;
  control: 'human' | 'cpu';
  difficulty: Difficulty;
  dieProfile: number[];
  space: string;
  coins: number;
  stars: number;
  items: ItemId[];
  colorMark: ColorMark | null;
  stats: PlayerStats;
  status: PlayerStatus;
}

export type Resume = { kind: 'move'; remaining: number } | { kind: 'land' };

export type Decision =
  | { kind: 'junction'; options: string[] }
  | { kind: 'buyStar'; price: number }
  | { kind: 'shop'; stock: { item: ItemId; price: number }[] }
  | { kind: 'bridgeToll'; price: number }
  | { kind: 'chestPick'; count: 3 }
  | { kind: 'duelTarget'; candidates: number[]; wager: number };

export type Phase =
  | { kind: 'start' }
  | { kind: 'preRoll'; slot: number }
  | { kind: 'rolling'; slot: number; dice: 1 | 2 }
  | { kind: 'decision'; slot: number; decision: Decision; resume: Resume }
  | { kind: 'turnEnd'; slot: number }
  | { kind: 'duel'; slot: number; target: number; wager: number }
  | { kind: 'roundEnd'; format: MinigameFormat; teams: [number[], number[]] }
  | { kind: 'gameOver'; ranking: number[] };

export type LuckyOutcome = 'coins5' | 'coins10' | 'item' | 'swap';
export type ChanceOutcome = 'swapCoins' | 'giveCoins' | 'swapStars';
export type ChestContent = 'coins10' | 'coins1' | 'bomb';
export type BonusKind = 'minigame' | 'coin' | 'event';

export interface MatchConfig {
  seed: number;
  totalRounds: number;
  characterDice: boolean;
  bonusStars: boolean;
  /** character is presentation only (which model wears the colour); default 'bunny' */
  players: { name: string; color: ColorId; character?: CharacterId; control: 'human' | 'cpu'; difficulty: Difficulty }[];
}

export interface BoardState {
  version: 1;
  boardId: string;
  seed: number;
  rngState: RngState;
  round: number;
  totalRounds: number;
  turnIndex: number;
  order: number[];
  players: PlayerState[];
  starSpace: string;
  starPrice: number;
  blueRedMultiplier: number;
  bonusStarsEnabled: boolean;
  flags: Record<string, boolean>;
  coinPiles: Record<string, number>;
  phase: Phase;
  recentMinigames: string[];
  pendingChest: ChestContent[] | null;
  debugNextRoll: number | null;
  log: GameEvent[];
}

export interface MinigameResult {
  /** groups of slots by rank: [[first...], [second...], ...] */
  placements: number[][];
  winners: number[];
}

export type Command =
  | { kind: 'continue' }
  | { kind: 'useItem'; item: ItemId }
  | { kind: 'roll' }
  | { kind: 'stopDie' }
  | { kind: 'answer'; value: string | number | boolean }
  | { kind: 'minigameResult'; result: MinigameResult };

export type GameEvent =
  | { kind: 'turnOrder'; rolls: number[]; order: number[] }
  | { kind: 'roundStart'; round: number; lastRounds: boolean }
  | { kind: 'turnStart'; slot: number }
  | { kind: 'itemUsed'; slot: number; item: ItemId }
  | { kind: 'rollStart'; slot: number; dice: 1 | 2; profile: number[] }
  | { kind: 'roll'; slot: number; faces: number[]; total: number; bonus: number }
  | { kind: 'hop'; slot: number; from: string; to: string; remaining: number }
  | { kind: 'coins'; slot: number; delta: number; reason: string; space?: string }
  | { kind: 'dazed'; slot: number; lost: number; scatter: { space: string; coins: number }[] }
  | { kind: 'pileCollected'; slot: number; space: string; coins: number }
  | { kind: 'starBought'; slot: number; space: string; price: number; newStarSpace: string }
  | { kind: 'itemGained'; slot: number; item: ItemId; source: 'space' | 'shop' | 'lucky' }
  | { kind: 'itemLost'; slot: number; item: ItemId }
  | { kind: 'teleport'; slot: number; from: string; to: string; via: 'cannon' | 'pipe' | 'bouncer' | 'gem' | 'compass' | 'swap' | 'back' }
  | { kind: 'flag'; flag: string; value: boolean; slot: number }
  | { kind: 'doorOpened'; slot: number; space: string }
  | { kind: 'landed'; slot: number; space: string; type: SpaceType; mark: ColorMark }
  | { kind: 'lucky'; slot: number; outcome: LuckyOutcome; target?: number }
  | { kind: 'chance'; a: number; b: number; outcome: ChanceOutcome; amount: number }
  | { kind: 'eventStart'; slot: number; event: EventId; space: string }
  | { kind: 'toll'; slot: number; paid: boolean; price: number }
  | { kind: 'crusher'; slot: number; space: string; victims: number[] }
  | { kind: 'chestOpened'; slot: number; pick: number; contents: ChestContent[] }
  | { kind: 'duelSet'; slot: number; target: number; wager: number }
  | { kind: 'turnEnd'; slot: number }
  | { kind: 'roundEnd'; round: number; marks: ColorMark[]; format: MinigameFormat; teams: [number[], number[]] }
  | { kind: 'payout'; format: MinigameFormat; deltas: number[]; winners: number[] }
  | { kind: 'bonusStar'; bonus: BonusKind; slots: number[]; values: number[] }
  | { kind: 'gameOver'; ranking: number[]; rollOff: number[] | null };

export class IllegalCommand extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'IllegalCommand';
  }
}
