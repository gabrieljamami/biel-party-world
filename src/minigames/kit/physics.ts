/**
 * Deterministic kinematic controller + simple collisions (TDD §15.4, D3). Pure TS, no three.js.
 * World units; Y up. A "Body" is a vertical cylinder (radius r, height h) standing on its base.
 */

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** knockback velocity, decays with friction */
  kx: number;
  kz: number;
  r: number;
  h: number;
  grounded: boolean;
  coyote: number; // seconds left of coyote time
  facing: number; // yaw radians, 0 = +Z
  alive: boolean;
  stun: number; // seconds
}

export const PHYS = {
  gravity: -30,
  jump: 11,
  coyote: 0.08,
  speed: 6,
  accel: 40,
  knockFriction: 6,
  killY: -6,
};

export function makeBody(x: number, z: number, y = 0): Body {
  return { x, y, z, vx: 0, vy: 0, vz: 0, kx: 0, kz: 0, r: 0.35, h: 1.6, grounded: true, coyote: 0, facing: 0, alive: true, stun: 0 };
}

export interface StepOpts {
  speed?: number;
  accel?: number;
  jump?: number;
  gravity?: number;
  /** ground height under (x,z), or null when there is no floor (falls) */
  floor: (x: number, z: number) => number | null;
  boxes?: readonly AABB[];
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/**
 * Advance a body one fixed step. moveX/moveZ in [-1,1] world directions.
 * Returns true if the body jumped this step.
 */
export function stepBody(b: Body, moveX: number, moveZ: number, jumpPressed: boolean, dt: number, o: StepOpts): boolean {
  const speed = o.speed ?? PHYS.speed;
  const accel = o.accel ?? PHYS.accel;
  if (b.stun > 0) {
    b.stun = Math.max(0, b.stun - dt);
    moveX = moveZ = 0;
    jumpPressed = false;
  }
  // horizontal velocity approaches target
  const tx = moveX * speed;
  const tz = moveZ * speed;
  const maxDv = accel * dt;
  b.vx += clamp(tx - b.vx, -maxDv, maxDv);
  b.vz += clamp(tz - b.vz, -maxDv, maxDv);
  if (moveX * moveX + moveZ * moveZ > 0.01) b.facing = Math.atan2(moveX, moveZ);
  // knockback decay
  const kf = Math.max(0, 1 - PHYS.knockFriction * dt);
  b.kx *= kf;
  b.kz *= kf;
  // jump
  let jumped = false;
  if (b.grounded) b.coyote = PHYS.coyote;
  else b.coyote = Math.max(0, b.coyote - dt);
  if (jumpPressed && b.coyote > 0) {
    b.vy = o.jump ?? PHYS.jump;
    b.grounded = false;
    b.coyote = 0;
    jumped = true;
  }
  b.vy += (o.gravity ?? PHYS.gravity) * dt;
  // integrate
  const prevY = b.y;
  b.x += (b.vx + b.kx) * dt;
  b.z += (b.vz + b.kz) * dt;
  b.y += b.vy * dt;
  if (o.bounds) {
    b.x = clamp(b.x, o.bounds.minX + b.r, o.bounds.maxX - b.r);
    b.z = clamp(b.z, o.bounds.minZ + b.r, o.bounds.maxZ - b.r);
  }
  // boxes
  let groundY: number | null = o.floor(b.x, b.z);
  if (o.boxes) {
    for (const box of o.boxes) {
      const res = cylinderVsAabb(b, prevY, box);
      if (res === 'top') groundY = groundY === null ? box.maxY : Math.max(groundY, box.maxY);
      else if (res === 'head') {
        if (b.vy > 0) b.vy = 0;
        b.y = box.minY - b.h;
      }
    }
  }
  // ground
  b.grounded = false;
  if (groundY !== null && b.vy <= 0 && b.y <= groundY && prevY >= groundY - 0.5) {
    b.y = groundY;
    b.vy = 0;
    b.grounded = true;
  }
  if (b.y < PHYS.killY) b.alive = false;
  return jumped;
}

/** Pushes the body out of the box sideways; reports landing on top or bumping the head. */
export function cylinderVsAabb(b: Body, prevY: number, box: AABB): 'none' | 'side' | 'top' | 'head' {
  const cx = clamp(b.x, box.minX, box.maxX);
  const cz = clamp(b.z, box.minZ, box.maxZ);
  const dx = b.x - cx;
  const dz = b.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= b.r * b.r) return 'none';
  if (b.y >= box.maxY - 0.05) return 'top';
  if (b.y + b.h <= box.minY + 0.05) return 'none';
  // came from above?
  if (prevY >= box.maxY - 0.1 && b.vy <= 0) return 'top';
  // came from below (head bump)
  if (prevY + b.h <= box.minY + 0.15 && b.vy > 0) return 'head';
  // side push
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    const push = b.r - d;
    b.x += (dx / d) * push;
    b.z += (dz / d) * push;
  } else {
    // centre inside: push along the smallest axis
    const pushes = [b.x - box.minX + b.r, box.maxX - b.x + b.r, b.z - box.minZ + b.r, box.maxZ - b.z + b.r];
    const i = pushes.indexOf(Math.min(...pushes));
    if (i === 0) b.x = box.minX - b.r;
    else if (i === 1) b.x = box.maxX + b.r;
    else if (i === 2) b.z = box.minZ - b.r;
    else b.z = box.maxZ + b.r;
  }
  return 'side';
}

/** Player-vs-player push apart. Iterate pairs in slot order for determinism (TDD §6.5). */
export function separateBodies(bodies: readonly Body[]): void {
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]!;
    if (!a.alive) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j]!;
      if (!b.alive) continue;
      if (Math.abs(a.y - b.y) > Math.max(a.h, b.h)) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const min = a.r + b.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 1e-4;
      const nx = d2 > 0 ? dx / d : 1;
      const nz = d2 > 0 ? dz / d : 0;
      const push = (min - d) / 2;
      a.x -= nx * push;
      a.z -= nz * push;
      b.x += nx * push;
      b.z += nz * push;
    }
  }
}

export function sphereVsBody(sx: number, sy: number, sz: number, sr: number, b: Body): boolean {
  const cy = clamp(sy, b.y, b.y + b.h);
  const dx = sx - b.x;
  const dy = sy - cy;
  const dz = sz - b.z;
  const r = sr + b.r;
  return dx * dx + dy * dy + dz * dz < r * r;
}

export function bodiesOverlap(a: Body, b: Body, extra = 0): boolean {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const r = a.r + b.r + extra;
  return dx * dx + dz * dz < r * r && Math.abs(a.y - b.y) < Math.max(a.h, b.h);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** Convert PlayerInput.move (y = screen up) into world x/z (camera looks toward -Z). */
export function moveToWorld(mx: number, my: number): [number, number] {
  return [mx, -my];
}
