/** Minigame contract (TDD §15.2). */
import type * as THREE from 'three';
import type { AssetRegistry } from '../assets/AssetRegistry';
import type { AssetId } from '../assets/manifest.gen';
import type { AudioBus } from '../core/AudioBus';
import type { PlayerInput } from '../core/input-types';
import type { Rng } from '../core/rng';
import type { CharacterView } from '../players/CharacterView';
import type { Difficulty, MinigameFormat, MinigameResult } from '../board/types';
import type { SimPlayer } from '../sim/headless';

export interface MinigamePlayer {
  slot: number;
  /** 0|1 for team formats (index into teams), null for FFA */
  team: 0 | 1 | null;
  view: CharacterView;
  cpu: boolean;
  difficulty: Difficulty;
  input: () => Readonly<PlayerInput>;
}

export interface MinigameContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  players: MinigamePlayer[];
  assets: AssetRegistry;
  rng: Rng;
  audio: AudioBus;
  format: MinigameFormat;
  teams: [number[], number[]];
  /** HUD line per slot (score, lives …), written by the game; shown by the UI */
  setScores(scores: (string | number)[]): void;
  /** seconds remaining (or -1 to hide) */
  setTimer(seconds: number): void;
  shake(amount: number): void;
  practice: boolean;
}

export interface MinigameInstance {
  start(): void;
  /** fixed 60 Hz logic */
  update(dt: number): void;
  /** frame rate: sync views, interpolate, clips */
  render(dt: number, alpha: number): void;
  isFinished(): boolean;
  getResult(): MinigameResult;
  dispose(): void;
  /**
   * Optional: a player who is on another level than the one on screen. Their marker then sits on the
   * top ('above') or bottom ('below') screen edge with an arrow, even if their character is hidden.
   */
  markerHint?(slot: number): 'above' | 'below' | null;
}

/** What a CPU policy may read: the game's logic state (opaque to the framework). */
export type CpuView = unknown;

export interface MinigameDef {
  id: string;
  title: string;
  formats: readonly MinigameFormat[];
  instructions: string;
  controls: { a?: string; b?: string; c?: string; move?: string };
  durationSec: number;
  /** show edge-of-screen arrows towards players who are off-screen (big / multi-level arenas) */
  edgeArrows?: boolean;
  assets: readonly AssetId[];
  create(ctx: MinigameContext): MinigameInstance & { cpuView(): CpuView };
  cpuPolicy(view: CpuView, slot: number, difficulty: Difficulty, rng: Rng): PlayerInput;
  simulate(players: SimPlayer[], format: MinigameFormat, rng: Rng, teams: [number[], number[]]): MinigameResult;
}
