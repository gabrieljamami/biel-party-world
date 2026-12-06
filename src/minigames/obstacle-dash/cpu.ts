/**
 * CPU for the obstacle race: run up the course in its own lane and read the section ahead. Logs: pick
 * the nearest log and lean against its spin. Spinners: jump the bar when it comes round. Pendulums:
 * wait before the swing line if the ball is about to pass. Walls: head for the widest gap of the next
 * row; hold back at the doors while they're shut. Slope: sidestep balls rolling down the lane.
 * The view is a few ticks old, so time-based hazards are judged `lead` ticks ahead.
 */
import { emptyInput, type PlayerInput } from '../../core/input-types';
import type { Difficulty } from '../../board/types';
import type { Rng } from '../../core/rng';
import { CPU_DRIVER } from '../../config/balance';
import { press } from '../kit/common';
import { cpuGrab } from '../kit/grab';
import { OD, dOf, doorGap, inPit, pendBall, spinAngle, wallGaps, type DashState } from './logic';

/** how far the CPU looks at the next hazard, per difficulty */
const CARE: Record<Difficulty, number> = { easy: 0.45, normal: 0.75, hard: 1 };

export function dashCpu(s: DashState, slot: number, d: Difficulty, rng: Rng): PlayerInput {
  const i = s.slots.indexOf(slot);
  const me = s.bodies[i];
  if (!me || s.finishAt[i]! >= 0) return emptyInput();
  const c = s.course;
  const lead = CPU_DRIVER[d].delayTicks;
  const now = s.tick + lead;
  const dist = dOf(me);
  // own lane: spread the field across the track
  const lane = -c.halfW + ((i + 0.5) / s.slots.length) * c.halfW * 2;
  let tx = lane * 0.6;
  let fwd = 1;
  let jump = false;
  const care = CARE[d];
  if (dist < OD.logsTo && !inPit(me)) {
    if (dist > OD.logsFrom - 3) {
      // nearest log; lean against its drift
      let log = c.logs[0]!;
      for (const l of c.logs) if (Math.abs(l.x - me.x) < Math.abs(log.x - me.x)) log = l;
      tx = log.x - log.drift * 0.25 * care;
      // line up before stepping on
      if (dist < OD.logsFrom + 0.3 && Math.abs(me.x - log.x) > 0.4) fwd = 0.25;
    }
  } else if (inPit(me)) {
    tx = me.x;
  } else if (dist < OD.wallsFrom) {
    // spinners: jump the bar as it reaches us
    for (const sp of c.spinners) {
      const rx = me.x - sp.x;
      const rz = me.z + sp.d;
      const r = Math.hypot(rx, rz);
      if (r > OD.spinLen + 0.6 || r < 0.2) continue;
      const pa = Math.atan2(rz, rx);
      // angle from either end of the bar to us, in the spin direction
      let best = Infinity;
      for (const off of [0, Math.PI]) {
        let da = (pa - (spinAngle(sp, now) + off)) * sp.dir;
        da = ((da % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        best = Math.min(best, da / OD.spinOmega);
      }
      if (best < 0.22 && me.grounded && rng.chance(0.35 + care * 0.65)) jump = true;
    }
    // pendulums: don't step into the swing line when the ball is about to come through
    for (const p of c.pendulums) {
      const gap = p.d - dist;
      if (gap < 0.8 || gap > 3.2) continue;
      for (const look of [0, 20, 40]) {
        const ball = pendBall(p, now + look);
        if (ball.y < 2.4 && Math.abs(ball.x - me.x) < OD.pendR + 1.2 && rng.chance(care)) fwd = 0;
      }
    }
    // avoid running straight into a spinner hub
    for (const sp of c.spinners) if (sp.d - dist > 0 && sp.d - dist < 4 && Math.abs(sp.x - tx) < 0.8) tx = sp.x + (me.x < sp.x ? -1.4 : 1.4);
  } else if (dist < OD.slopeFrom - 1) {
    // sliding walls: widest gap of the next row
    const row = c.walls.find((w) => w.d + 0.6 > dist);
    if (row) {
      let bx = 0;
      let bw = -1;
      for (const [x, w] of wallGaps(c, row, now)) if (w > bw + 0.3 || (Math.abs(w - bw) <= 0.3 && Math.abs(x - me.x) < Math.abs(bx - me.x))) [bx, bw] = [x, w];
      tx = bx;
      if (bw < 0.9 && row.d - dist < 2.5 && row.d - dist > 0.6) fwd = 0;
    } else {
      // the doors
      tx = 0;
      const gap = doorGap(now + 20);
      if (gap < 1.4 && OD.doorD - dist < 3 && OD.doorD - dist > 0.7) fwd = 0;
    }
  } else {
    // slope: sidestep balls coming down our line
    tx = me.x * 0.9;
    let threat: { x: number; r: number } | null = null;
    let near = Infinity;
    for (const b of s.balls) {
      const bd = b.d - (OD.ballSpeed * lead) / 60;
      const ahead = bd - dist;
      if (ahead < -0.5 || ahead > 6 + care * 6) continue;
      if (Math.abs(b.x - me.x) > b.r + 1.1) continue;
      if (ahead < near) {
        near = ahead;
        threat = b;
      }
    }
    if (threat && rng.chance(0.4 + care * 0.6)) {
      const side = me.x >= threat.x ? 1 : -1;
      let x = threat.x + side * (threat.r + 1.6);
      if (Math.abs(x) > c.halfW - 0.5) x = threat.x - side * (threat.r + 1.6);
      tx = x;
      // too close to get clear: let it pass
      if (near < 2) fwd = 0.2;
    }
  }
  const out = emptyInput();
  const dx = Math.max(-1, Math.min(1, (tx - me.x) * 1.2));
  out.move.x = dx;
  // screen up = −Z = forward
  out.move.y = fwd;
  const len = Math.hypot(out.move.x, out.move.y);
  if (len > 1) {
    out.move.x /= len;
    out.move.y /= len;
  }
  if (jump) press(out, 'a');
  if (jump) return out;
  return cpuGrab(s.grab, s.bodies, i, out, d, rng, () => true, (j) => s.finishAt[j]! < 0);
}
