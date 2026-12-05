/**
 * CPU (TDD §15.6, role state machine): the highest slot of a team builds, everyone else carries.
 * The builder waits at the edge; carriers shuttle crates and pass them. Either role adapts when a
 * teammate is not doing their part (e.g. an idle human). Empty-handed carriers near the pile
 * sometimes grab a rival.
 */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { BR, edgeX, laneZOf, type BridgeState } from './logic';
import { seek, press } from '../kit/common';
import { cpuGrab } from '../kit/grab';

export function bridgeCpu(s: BridgeState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.respawn[i]! > 0) return emptyInput();
  const out = role(s, i);
  if (s.carrying[i] || me.x > BR.gapStart - 0.5) return out;
  return cpuGrab(s.grab, s.bodies, i, out, d, rng, (a, b) => s.team[a] !== s.team[b], (j) => s.respawn[j] === 0);
}

function role(s: BridgeState, i: number): PlayerInput {
  const me = s.bodies[i]!;
  const t = s.team[i]!;
  const lz = laneZOf(t);
  const built = s.built[t]!;
  if (built >= BR.slots) return seek(me, BR.goalMaxX - 1, lz, 0.1);
  const members = s.slots.map((_, j) => j).filter((j) => s.team[j] === t);
  const builder = members.length > 1 ? members.reduce((a, j) => (s.slots[j]! > s.slots[a]! ? j : a), members[0]!) : -1;
  const isBuilder = builder === i;
  const k = members.indexOf(i);
  const edge = edgeX(built);
  const atEdge = (x: number) => x >= edge - BR.placeReach + 0.1;
  if (s.carrying[i]) {
    // hand over if the builder is waiting at the edge and we are still far from it
    const bb = builder >= 0 && !isBuilder ? s.bodies[builder]! : null;
    if (bb && !s.carrying[builder] && s.respawn[builder] === 0 && atEdge(bb.x) && !atEdge(me.x)) {
      const out = seek(me, bb.x - 0.9, bb.z, 0.1);
      if (Math.hypot(bb.x - me.x, bb.z - me.z) < BR.passReach - 0.2) press(out);
      return out;
    }
    const out = seek(me, edge - 0.6, lz, 0.15);
    if (atEdge(me.x) && Math.abs(me.z - lz) < BR.deckHalf) press(out);
    return out;
  }
  // empty-handed
  const fetching = (j: number) => {
    const b = s.bodies[j]!;
    return s.carrying[j]! || b.x < BR.pickupX + 1.5 || (b.vx < -1 && s.respawn[j] === 0);
  };
  const carrierBusy = members.some((j) => j !== i && fetching(j));
  if (isBuilder && carrierBusy) return seek(me, edge - 0.6, lz + 0.35, 0.2);
  const out = seek(me, BR.pileX + 0.6, lz + (k % 2 === 0 ? -0.5 : 0.5), 0.15);
  if (me.x <= BR.pickupX) press(out);
  return out;
}
