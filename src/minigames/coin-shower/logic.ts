/** Coin Shower (PRD §5.2 #1): coins and bombs fall for 30 s; a bomb stuns for 1.5 s. Pure. */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, sphereVsBody, dist2, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, isHeld, type GrabState } from '../kit/grab';
import { placementsByScore, ringSpawn } from '../kit/common';
import type { MinigameResult } from '../../board/types';

export const CS = {
  half: 6.6,
  durationTicks: 30 * 60,
  dropY: 13,
  fallSpeed: 7.5,
  spawnTicks4: 11, // spawn interval with 4 players (fewer players → slower, same per-player rate)
  bombChance: 0.2,
  bombChanceEnd: 0.32,
  stunSec: 1.5,
  blastR: 1.5,
  pickupR: 0.95,
  groundLife: 90,
  goldChance: 0.08,
};

export interface Item {
  id: number;
  kind: 'coin' | 'gold' | 'bomb';
  x: number;
  y: number;
  z: number;
  alive: boolean;
  ground: number; // ticks on the ground
}

export type CsEvent = { kind: 'pickup'; slot: number; x: number; z: number; value: number } | { kind: 'boom'; x: number; z: number; hit: number[] };

/** arena half size: 7×7 tiles up to 4 players, 9×9 with more */
export const csHalf = (players: number): number => (players > 4 ? 8.6 : CS.half);

export interface CoinShowerState {
  tick: number;
  slots: number[];
  half: number;
  grab: GrabState;
  bodies: Body[];
  scores: number[]; // by player index
  items: Item[];
  nextId: number;
  spawnIn: number;
  events: CsEvent[];
  finished: boolean;
}

export function createCoinShower(slots: number[]): CoinShowerState {
  return {
    tick: 0,
    slots: slots.slice(),
    half: csHalf(slots.length),
    grab: makeGrab(slots.length),
    bodies: slots.map((_, i) => {
      const p = ringSpawn(slots.length, slots.length > 4 ? 4.5 : 3, i);
      return makeBody(p.x, p.z);
    }),
    scores: slots.map(() => 0),
    items: [],
    nextId: 1,
    spawnIn: 30,
    events: [],
    finished: false,
  };
}


export function stepCoinShower(s: CoinShowerState, inputs: readonly Readonly<PlayerInput>[], rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const h = s.half;
  const floor = (x: number, z: number) => (Math.abs(x) <= h + 0.4 && Math.abs(z) <= h + 0.4 ? 0 : null);
  const bounds = { minX: -h, maxX: h, minZ: -h, maxZ: h };
  grabUpdate(s.grab, s.bodies, inputs, dt, () => true, () => true);
  s.bodies.forEach((b, i) => {
    const m = grabMove(s.grab, i, inputs[i]!);
    stepBody(b, m.x, m.z, m.jump, dt, { floor, bounds, speed: PHYS.speed * m.speedK });
  });
  separateBodies(s.bodies);
  grabPin(s.grab, s.bodies);
  // spawn
  if (--s.spawnIn <= 0) {
    s.spawnIn = Math.round((CS.spawnTicks4 * 4) / Math.max(1, s.slots.length));
    const k = s.tick / CS.durationTicks;
    const bombP = CS.bombChance + (CS.bombChanceEnd - CS.bombChance) * k;
    const r = rng.next();
    const kind: Item['kind'] = r < bombP ? 'bomb' : r < bombP + CS.goldChance ? 'gold' : 'coin';
    s.items.push({ id: s.nextId++, kind, x: rng.range(-h + 0.6, h - 0.6), y: CS.dropY, z: rng.range(-h + 0.6, h - 0.6), alive: true, ground: 0 });
  }
  // items
  for (const it of s.items) {
    if (!it.alive) continue;
    if (it.y > 0) {
      it.y = Math.max(0, it.y - CS.fallSpeed * dt);
      if (it.kind === 'bomb') {
        const hitBody = s.bodies.some((b) => sphereVsBody(it.x, it.y + 0.3, it.z, 0.35, b));
        if (it.y === 0 || hitBody) explode(s, it);
        continue;
      }
    } else it.ground++;
    if (it.kind !== 'bomb') {
      for (let i = 0; i < s.bodies.length; i++) {
        const b = s.bodies[i]!;
        if (b.stun > 0 || isHeld(s.grab, i)) continue;
        if (dist2(b.x, b.z, it.x, it.z) < CS.pickupR * CS.pickupR && it.y < b.y + b.h + 0.3) {
          it.alive = false;
          const value = it.kind === 'gold' ? 3 : 1;
          s.scores[i]! += value;
          s.events.push({ kind: 'pickup', slot: s.slots[i]!, x: it.x, z: it.z, value });
          break;
        }
      }
      if (it.ground > CS.groundLife) it.alive = false;
    }
  }
  s.items = s.items.filter((it) => it.alive);
  if (s.tick >= CS.durationTicks) s.finished = true;
}

function explode(s: CoinShowerState, it: Item): void {
  it.alive = false;
  const hit: number[] = [];
  s.bodies.forEach((b, i) => {
    const d2 = dist2(b.x, b.z, it.x, it.z);
    if (d2 < CS.blastR * CS.blastR && b.y < it.y + 2) {
      b.stun = CS.stunSec;
      const d = Math.sqrt(d2) || 1;
      b.kx += ((b.x - it.x) / d) * 6;
      b.kz += ((b.z - it.z) / d) * 6;
      hit.push(s.slots[i]!);
    }
  });
  s.events.push({ kind: 'boom', x: it.x, z: it.z, hit });
}

export function coinShowerResult(s: CoinShowerState): MinigameResult {
  return placementsByScore(s.slots, (slot) => s.scores[s.slots.indexOf(slot)]!);
}
