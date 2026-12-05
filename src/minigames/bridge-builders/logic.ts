/**
 * Bridge Builders (PRD §5.2 #8, team vs team): each team has a lane with a gap of 8 slots. Grab a
 * crate from the pile (A), pass it to a teammate (A near them) or place it as the next plank (A at
 * the bridge edge). The start platform is shared: rivals can be grabbed there (C), and a grabbed
 * carrier drops their crate. First team to reach the goal wins. Pure.
 */
import type { Rng } from '../../core/rng';
import type { PlayerInput } from '../../core/input-types';
import { makeBody, stepBody, separateBodies, PHYS, type Body } from '../kit/physics';
import { makeGrab, grabUpdate, grabMove, grabPin, isHeld, type GrabState } from '../kit/grab';
import { teamResult } from '../kit/common';
import type { MinigameResult } from '../../board/types';

export const BR = {
  slots: 8,
  slotLen: 1.5,
  gapStart: -6,
  startMinX: -10,
  goalX: 6.4,
  goalMaxX: 10,
  laneZ: [-2.6, 2.6] as const,
  laneHalf: 1.6,
  /** half depth of the shared start platform */
  startHalfZ: 4.6,
  deckHalf: 1.05,
  pileX: -9.3,
  pickupX: -8.2,
  placeReach: 1.3,
  passReach: 1.5,
  carrySpeed: PHYS.speed * 0.8,
  respawnTicks: 60,
  maxTicks: 75 * 60,
};

export type BrEvent =
  | { kind: 'pickup'; slot: number }
  | { kind: 'pass'; from: number; to: number }
  | { kind: 'place'; team: number; index: number }
  | { kind: 'fall'; slot: number }
  | { kind: 'drop'; slot: number }
  | { kind: 'win'; team: number };

export interface BridgeState {
  tick: number;
  slots: number[];
  team: number[]; // per participant: 0|1 (lane)
  bodies: Body[];
  grab: GrabState;
  carrying: boolean[];
  respawn: number[];
  built: [number, number];
  events: BrEvent[];
  winner: number; // team index, -1 none
  finished: boolean;
}

export const edgeX = (built: number) => BR.gapStart + built * BR.slotLen;
export const laneZOf = (t: number): number => (t === 1 ? BR.laneZ[1] : BR.laneZ[0]);

export function createBridge(slots: number[], teams: [number[], number[]]): BridgeState {
  const team = slots.map((s) => (teams[1].includes(s) ? 1 : 0));
  const count = [0, 0];
  return {
    tick: 0,
    slots: slots.slice(),
    team,
    bodies: slots.map((_, i) => {
      const t = team[i]!;
      const k = count[t]!++;
      return makeBody(-7.4 - (k >> 1) * 1.3, laneZOf(t) + (k % 2 === 0 ? -0.6 : 0.6));
    }),
    grab: makeGrab(slots.length),
    carrying: slots.map(() => false),
    respawn: slots.map(() => 0),
    built: [0, 0],
    events: [],
    winner: -1,
    finished: false,
  };
}

function floorFor(s: BridgeState, t: number) {
  const lz = laneZOf(t);
  return (x: number, z: number): number | null => {
    if (x < BR.gapStart) return 0;
    if (x >= BR.gapStart + BR.slots * BR.slotLen) return 0;
    const k = Math.floor((x - BR.gapStart) / BR.slotLen);
    return k < s.built[t]! && Math.abs(z - lz) <= BR.deckHalf ? 0 : null;
  };
}

export function stepBridge(s: BridgeState, inputs: readonly Readonly<PlayerInput>[], _rng: Rng, dt: number): void {
  if (s.finished) return;
  s.tick++;
  const floors = [floorFor(s, 0), floorFor(s, 1)];
  grabUpdate(s.grab, s.bodies, inputs, dt, (i, j) => s.team[i] !== s.team[j], (i) => s.respawn[i] === 0);
  s.bodies.forEach((b, i) => {
    const t = s.team[i]!;
    if (s.respawn[i]! > 0) {
      if (--s.respawn[i]! === 0) {
        Object.assign(b, makeBody(-8, laneZOf(t)));
      } else {
        b.vy -= 30 * dt;
        b.y += b.vy * dt;
      }
      return;
    }
    const inp = inputs[i]!;
    const lz = laneZOf(t);
    const held = isHeld(s.grab, i);
    if (held && s.carrying[i]) {
      s.carrying[i] = false; // a grabbed carrier drops the crate
      s.events.push({ kind: 'drop', slot: s.slots[i]! });
    }
    const m = grabMove(s.grab, i, inp);
    // the start platform is shared by both teams; past it everyone stays in their own lane
    const onStart = b.x < BR.gapStart - 0.3;
    const zr = onStart ? { minZ: -BR.startHalfZ, maxZ: BR.startHalfZ } : { minZ: lz - BR.laneHalf, maxZ: lz + BR.laneHalf };
    stepBody(b, m.x, m.z, false, dt, {
      floor: floors[t]!,
      speed: (s.carrying[i] ? BR.carrySpeed : PHYS.speed) * m.speedK,
      bounds: { minX: BR.startMinX, maxX: BR.goalMaxX, ...zr },
    });
    // only your own lane leads onto the bridge
    if (Math.abs(b.z - lz) > BR.deckHalf - b.r + 0.05) b.x = Math.min(b.x, BR.gapStart - b.r);
    // the unfinished edge and the deck sides act as a rail: nobody walks into the gap
    if (b.x > BR.gapStart - b.r && s.built[t]! < BR.slots) b.x = Math.min(b.x, edgeX(s.built[t]!) - b.r);
    if (b.x > BR.gapStart - 0.2 && b.x < BR.gapStart + BR.slots * BR.slotLen + 0.2) b.z = Math.max(lz - BR.deckHalf + b.r, Math.min(lz + BR.deckHalf - b.r, b.z));
    if (!b.grounded && b.y < -1.2) {
      s.respawn[i] = BR.respawnTicks;
      s.carrying[i] = false;
      s.events.push({ kind: 'fall', slot: s.slots[i]! });
      return;
    }
    if (inp.a.pressed && b.grounded && !held) action(s, i);
    if (b.x >= BR.goalX && s.winner < 0) {
      s.winner = t;
      s.events.push({ kind: 'win', team: t });
      s.finished = true;
    }
  });
  separateBodies(s.bodies.filter((_, i) => s.respawn[i] === 0));
  grabPin(s.grab, s.bodies);
  if (!s.finished && s.tick >= BR.maxTicks) {
    s.finished = true;
    const far = (t: number) => Math.max(...s.bodies.filter((_, i) => s.team[i] === t).map((b) => b.x));
    s.winner = s.built[0] !== s.built[1] ? (s.built[0] > s.built[1] ? 0 : 1) : far(0) >= far(1) ? 0 : 1;
  }
}

function action(s: BridgeState, i: number): void {
  const b = s.bodies[i]!;
  const t = s.team[i]!;
  if (!s.carrying[i]) {
    if (b.x <= BR.pickupX) {
      s.carrying[i] = true;
      s.events.push({ kind: 'pickup', slot: s.slots[i]! });
    }
    return;
  }
  // place a plank at the edge
  if (s.built[t]! < BR.slots && b.x >= edgeX(s.built[t]!) - BR.placeReach && Math.abs(b.z - laneZOf(t)) <= BR.deckHalf + 0.3) {
    s.carrying[i] = false;
    s.events.push({ kind: 'place', team: t, index: s.built[t]! });
    s.built[t]!++;
    return;
  }
  // pass to the teammate
  for (let j = 0; j < s.bodies.length; j++) {
    if (j === i || s.team[j] !== t || s.carrying[j] || s.respawn[j]! > 0) continue;
    const o = s.bodies[j]!;
    if (Math.hypot(o.x - b.x, o.z - b.z) <= BR.passReach) {
      s.carrying[i] = false;
      s.carrying[j] = true;
      s.events.push({ kind: 'pass', from: s.slots[i]!, to: s.slots[j]! });
      return;
    }
  }
}

export function bridgeResult(s: BridgeState, teams: [number[], number[]]): MinigameResult {
  return teamResult(teams, s.winner !== 1);
}
