import * as THREE from 'three';
import type { MinigameContext, MinigameDef } from '../Minigame';
import { registerMinigame } from '../registry';
import { createDash, stepDash, dashResult, graceLeft, dOf, floorAt, pendBall, spinAngle, wallShift, doorGap, OD, type DashState } from './logic';
import { dashCpu } from './cpu';
import { BodyView, grabSounds } from '../kit/Arena';
import { isHeld } from '../kit/grab';
import { Bursts } from '../kit/Fx';
import { skillSimulate } from '../../sim/headless';
import { AssetRegistry, type AssetInstance } from '../../assets/AssetRegistry';

const PITCH = THREE.MathUtils.degToRad(52);
const CAM_DIST = 27;
const BALLS = 24;
const COL = {
  track: '#9ad7ff',
  trackSide: '#4f86d9',
  stripe: '#ffffff',
  slime: '#78e05a',
  slimeDark: '#3f9e35',
  log: '#c47a3c',
  logRing: '#8a4f22',
  rail: '#ff5fa2',
  spin: '#ff8a2f',
  pillar: '#f4f4f4',
  pend: '#ff4fa3',
  frame: '#6c5ce7',
  wall: '#ffd23f',
  door: '#9b6bff',
  balls: ['#ff5a46', '#3fa9f5', '#ffd23f', '#7ed957'],
};

class ObstacleDash {
  readonly s: DashState;
  private root = new THREE.Group();
  private own: { geo: THREE.BufferGeometry[]; mat: THREE.Material[] } = { geo: [], mat: [] };
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private logs: THREE.Group[] = [];
  private spinners: THREE.Group[] = [];
  private pendulums: THREE.Group[] = [];
  private walls: THREE.Mesh[][] = [];
  private doors: THREE.Mesh[] = [];
  private balls: THREE.Mesh[] = [];
  private flags: AssetInstance[] = [];
  private views: BodyView[];
  private bursts: Bursts;
  private splash: Bursts;
  private started = false;
  private t = 0;
  private camD = 0;
  private camY = 0;
  private places: number[];

  constructor(private ctx: MinigameContext) {
    const { scene, players, assets } = ctx;
    scene.add(this.root);
    this.s = createDash(players.map((p) => p.slot));
    this.places = players.map(() => 0);
    this.buildCourse(assets);
    this.bursts = new Bursts(this.root, '#ffffff');
    this.splash = new Bursts(this.root, COL.slime);
    this.views = players.map((p) => new BodyView(p));
    this.s.bodies.forEach((b, i) => this.views[i]!.snap(b));
    this.camD = this.focusD();
    this.camY = floorAt(this.camD) ?? 0;
    this.placeCamera();
    ctx.setTimer(-1);
    this.scores();
  }

  private mat(color: string, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const key = color + JSON.stringify(extra);
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
      this.mats.set(key, m);
    }
    return m;
  }

  private mesh(geo: THREE.BufferGeometry, color: string | THREE.Material, parent: THREE.Object3D = this.root, extra: THREE.MeshStandardMaterialParameters = {}): THREE.Mesh {
    this.own.geo.push(geo);
    const m = new THREE.Mesh(geo, typeof color === 'string' ? this.mat(color, extra) : color);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** a box spanning distance d0..d1 (top at y), full track width */
  private slab(d0: number, d1: number, y: number, color: string, halfW = this.s.course.halfW, thick = 1): THREE.Mesh {
    const m = this.mesh(new THREE.BoxGeometry(halfW * 2, thick, d1 - d0), color);
    m.position.set(0, y - thick / 2, -(d0 + d1) / 2);
    return m;
  }

  private buildCourse(assets: MinigameContext['assets']): void {
    const c = this.s.course;
    const hw = c.halfW;
    // flat parts of the track, with white stripes every few metres
    for (const [d0, d1] of [
      [-1.5, OD.logsFrom],
      [OD.logsTo, OD.slopeFrom],
    ] as const) {
      this.slab(d0, d1, 0, COL.track);
      for (let d = d0 + 2; d < d1 - 1; d += 4) {
        const st = this.mesh(new THREE.BoxGeometry(hw * 2, 0.02, 0.25), COL.stripe);
        st.position.set(0, 0.01, -d);
        st.castShadow = false;
      }
    }
    this.slab(OD.slopeTo, OD.end + 1, OD.slopeTop, COL.track);
    // the slime pit and its ramp back up
    const pit = this.mesh(new THREE.BoxGeometry(hw * 2, 0.6, OD.pitRampFrom - OD.logsFrom), COL.slime, this.root, { roughness: 0.25, emissive: COL.slimeDark, emissiveIntensity: 0.25 });
    pit.position.set(0, OD.pitY - 0.3, -(OD.logsFrom + OD.pitRampFrom) / 2);
    const rampLen = Math.hypot(OD.logsTo - OD.pitRampFrom, -OD.pitY);
    const ramp = this.mesh(new THREE.BoxGeometry(hw * 2, 0.6, rampLen), COL.slime, this.root, { roughness: 0.25, emissive: COL.slimeDark, emissiveIntensity: 0.25 });
    ramp.rotation.x = Math.atan2(-OD.pitY, OD.logsTo - OD.pitRampFrom);
    ramp.position.set(0, OD.pitY / 2 - 0.3, -(OD.pitRampFrom + OD.logsTo) / 2);
    // the slippery slope
    const run = OD.slopeTo - OD.slopeFrom;
    const slopeLen = Math.hypot(run, OD.slopeTop);
    const slope = this.mesh(new THREE.BoxGeometry(hw * 2, 1, slopeLen), COL.slime, this.root, { roughness: 0.15, emissive: COL.slimeDark, emissiveIntensity: 0.2 });
    slope.rotation.x = Math.atan2(OD.slopeTop, run);
    slope.position.set(0, OD.slopeTop / 2 - 0.5 / Math.cos(slope.rotation.x), -(OD.slopeFrom + OD.slopeTo) / 2);
    // side rails (visual: the bounds keep players on the track)
    const railLen = OD.end + 2.5;
    for (const sx of [-1, 1]) {
      for (const [d0, d1, y0, y1] of [
        [-1.5, OD.slopeFrom, 0, 0],
        [OD.slopeFrom, OD.slopeTo, 0, OD.slopeTop],
        [OD.slopeTo, OD.end + 1, OD.slopeTop, OD.slopeTop],
      ] as const) {
        const len = Math.hypot(d1 - d0, y1 - y0);
        const r = this.mesh(new THREE.BoxGeometry(0.35, 0.7, len), COL.rail);
        r.rotation.x = Math.atan2(y1 - y0, d1 - d0);
        r.position.set(sx * (hw + 0.18), (y0 + y1) / 2 + 0.2, -(d0 + d1) / 2);
      }
    }
    void railLen;
    // spinning logs
    for (const l of c.logs) {
      const outer = new THREE.Group();
      outer.position.set(l.x, -OD.logHalf, -(OD.logsFrom + OD.logsTo) / 2);
      const len = OD.logsTo - OD.logsFrom;
      const body = this.mesh(new THREE.CylinderGeometry(OD.logHalf, OD.logHalf, len, 18).rotateX(Math.PI / 2), COL.log, outer);
      body.castShadow = true;
      // stripes along the log show it spinning
      for (let k = 0; k < 4; k++) {
        const st = this.mesh(new THREE.BoxGeometry(0.16, 0.08, len + 0.02), COL.logRing, outer);
        const a = (k / 4) * Math.PI * 2;
        st.position.set(Math.cos(a) * OD.logHalf, Math.sin(a) * OD.logHalf, 0);
        st.rotation.z = a + Math.PI / 2;
      }
      this.root.add(outer);
      this.logs.push(outer);
    }
    // spinners: a pillar and a bar through it at knee height
    for (const sp of c.spinners) {
      const g = new THREE.Group();
      g.position.set(sp.x, 0, -sp.d);
      const pillar = this.mesh(new THREE.CylinderGeometry(0.35, 0.42, 1.5, 14).translate(0, 0.75, 0), COL.pillar, g);
      pillar.castShadow = true;
      const bar = new THREE.Group();
      this.mesh(new THREE.BoxGeometry(OD.spinLen * 2, 0.32, 0.32).translate(0, 0.5, 0), COL.spin, bar);
      for (const sx of [-1, 1]) this.mesh(new THREE.SphereGeometry(0.24, 10, 8).translate(sx * OD.spinLen, 0.5, 0), COL.pillar, bar);
      g.add(bar);
      this.root.add(g);
      this.spinners.push(bar);
    }
    // pendulums: a frame across the track, rope and a big ball
    for (const p of c.pendulums) {
      for (const sx of [-1, 1]) {
        const post = this.mesh(new THREE.CylinderGeometry(0.3, 0.35, OD.pendPivot + 0.6, 10), COL.frame);
        post.position.set(sx * (hw + 0.8), (OD.pendPivot + 0.6) / 2, -p.d);
      }
      const beam = this.mesh(new THREE.BoxGeometry(hw * 2 + 2.2, 0.5, 0.5), COL.frame);
      beam.position.set(0, OD.pendPivot + 0.3, -p.d);
      const swing = new THREE.Group();
      swing.position.set(0, OD.pendPivot, -p.d);
      const rope = this.mesh(new THREE.CylinderGeometry(0.07, 0.07, OD.pendLen, 6).translate(0, -OD.pendLen / 2, 0), '#444a55', swing);
      rope.castShadow = false;
      this.mesh(new THREE.SphereGeometry(OD.pendR, 24, 16).translate(0, -OD.pendLen, 0), COL.pend, swing);
      this.mesh(new THREE.TorusGeometry(OD.pendR * 1.0, 0.14, 8, 28).rotateY(Math.PI / 2).translate(0, -OD.pendLen, 0), COL.stripe, swing);
      this.root.add(swing);
      this.pendulums.push(swing);
    }
    // sliding walls and the doors
    const wallGeo = (w: number) => new THREE.BoxGeometry(w, OD.wallH, OD.wallThick);
    const blk = hw - OD.wallGap;
    for (const w of c.walls) {
      const pair = [-1, 1].map(() => {
        const m = this.mesh(wallGeo(blk), COL.wall);
        m.position.set(0, OD.wallH / 2, -w.d);
        return m;
      });
      this.walls.push(pair);
    }
    for (let k = 0; k < 2; k++) {
      const m = this.mesh(wallGeo(hw + 1), COL.door);
      m.position.set(0, OD.wallH / 2, -OD.doorD);
      this.doors.push(m);
    }
    // rolling balls (pooled)
    const ballGeo = new THREE.SphereGeometry(1, 22, 16);
    this.own.geo.push(ballGeo);
    for (let k = 0; k < BALLS; k++) {
      const m = new THREE.Mesh(ballGeo, this.mat(COL.balls[k % COL.balls.length]!));
      m.castShadow = true;
      m.visible = false;
      // a band so the roll shows
      const band = this.mesh(new THREE.TorusGeometry(1, 0.12, 8, 24), COL.stripe, m);
      band.castShadow = false;
      this.root.add(m);
      this.balls.push(m);
    }
    // start line and the finish: checkered strip, arch and flags
    const start = this.mesh(new THREE.BoxGeometry(hw * 2, 0.03, 0.5), COL.stripe);
    start.position.set(0, 0.02, -0.2);
    const cells = Math.round(hw * 2);
    for (let k = 0; k < cells; k++)
      for (let r = 0; r < 2; r++) {
        const sq = this.mesh(new THREE.BoxGeometry(1, 0.03, 0.5), (k + r) % 2 === 0 ? '#1d1d1d' : '#ffffff');
        sq.castShadow = false;
        sq.position.set(-hw + 0.5 + k, OD.slopeTop + 0.02, -OD.finish + 0.25 - r * 0.5);
      }
    for (const sx of [-1, 1]) {
      const post = this.mesh(new THREE.CylinderGeometry(0.3, 0.3, 5, 10), COL.rail);
      post.position.set(sx * (hw + 0.6), OD.slopeTop + 2.5, -OD.finish);
      const flag = assets.instance('Goal_Flag', { scale: 1.4 });
      flag.position.set(sx * (hw - 0.8), OD.slopeTop, -OD.end + 1);
      this.root.add(flag);
      this.flags.push(flag);
    }
    const banner = this.mesh(new THREE.BoxGeometry(hw * 2 + 1.6, 0.9, 0.3), COL.frame);
    banner.position.set(0, OD.slopeTop + 5, -OD.finish);
  }

  private scores(): void {
    const out: (string | number)[] = Array<string | number>(8).fill('');
    this.s.slots.forEach((slot, i) => {
      out[slot] = this.places[i]! > 0 ? `${this.places[i]}º` : `${Math.max(0, Math.round((this.s.best[i]! / OD.finish) * 100))}%`;
    });
    this.ctx.setScores(out);
  }

  start(): void {
    this.started = true;
  }

  update(dt: number): void {
    if (!this.started) return;
    stepDash(this.s, this.ctx.players.map((p) => p.input()), this.ctx.rng, dt);
    this.s.bodies.forEach((b, i) => this.views[i]!.push(b));
    const g = graceLeft(this.s);
    this.ctx.setTimer(g >= 0 ? g / 60 : -1);
    if (this.s.tick % 30 === 0) this.scores();
  }

  /** what the camera follows: the humans still running (their middle), else the leader */
  private focusD(): number {
    const running = (i: number) => this.s.finishAt[i]! < 0;
    const humans = this.ctx.players.map((p, i) => i).filter((i) => !this.ctx.players[i]!.cpu && running(i));
    const pool = humans.length ? humans : this.s.bodies.map((_, i) => i).filter(running);
    if (!pool.length) return OD.finish;
    const ds = pool.map((i) => dOf(this.s.bodies[i]!));
    if (!humans.length) return Math.max(...ds);
    return (Math.min(...ds) + Math.max(...ds)) / 2;
  }

  private placeCamera(): void {
    const cam = this.ctx.camera;
    const target = new THREE.Vector3(0, this.camY + 0.5, -this.camD - 3);
    cam.position.set(0, target.y + Math.sin(PITCH) * CAM_DIST, target.z + Math.cos(PITCH) * CAM_DIST);
    cam.lookAt(target);
    cam.updateProjectionMatrix();
  }

  render(dt: number, alpha: number): void {
    this.t += dt;
    const a = this.ctx.audio;
    const s = this.s;
    for (const e of s.events) {
      const i = e.kind === 'ball' ? -1 : s.slots.indexOf(e.slot);
      const b = i >= 0 ? s.bodies[i]! : null;
      if (e.kind === 'finish') {
        this.places[i] = e.place;
        a.play(e.place === 1 ? 'finish' : 'star', { volume: e.place === 1 ? 1 : 0.6 });
        this.bursts.spawn(b!.x, b!.y + 1, b!.z, 2, 0.5);
        this.scores();
      } else if (e.kind === 'hit') {
        a.play(e.by === 'pend' ? 'boom' : 'bonk', { volume: 0.7 });
        if (!this.ctx.players[i]!.cpu) this.ctx.shake(0.25);
        this.bursts.spawn(b!.x, b!.y + 1, b!.z, 1, 0.3);
      } else if (e.kind === 'splash') {
        a.play('land', { volume: 0.6 });
        this.splash.spawn(b!.x, OD.pitY + 0.2, b!.z, 1.4, 0.4);
      }
    }
    s.events.length = 0;
    grabSounds(s.grab, a);
    // moving parts, at render time (interpolated by alpha)
    const tick = s.tick + (this.started ? alpha : 0);
    const sec = tick / 60;
    s.course.logs.forEach((l, k) => (this.logs[k]!.rotation.z = (-sec * l.drift) / OD.logHalf));
    s.course.spinners.forEach((sp, k) => (this.spinners[k]!.rotation.y = -spinAngle(sp, tick)));
    s.course.pendulums.forEach((p, k) => {
      const ball = pendBall(p, tick);
      this.pendulums[k]!.rotation.z = Math.atan2(ball.x, OD.pendPivot - ball.y);
    });
    const hw = s.course.halfW;
    const blk = hw - OD.wallGap;
    s.course.walls.forEach((w, k) => {
      const o = wallShift(w, tick);
      this.walls[k]![0]!.position.x = -hw + o + blk / 2;
      this.walls[k]![1]!.position.x = hw - o - blk / 2;
    });
    const g = doorGap(tick) / 2;
    this.doors[0]!.position.x = -g - (hw + 1) / 2;
    this.doors[1]!.position.x = g + (hw + 1) / 2;
    this.balls.forEach((m, k) => {
      const ball = s.balls[k];
      m.visible = !!ball;
      if (!ball) return;
      const d = ball.d - (this.started ? (OD.ballSpeed * alpha) / 60 : 0);
      m.scale.setScalar(ball.r);
      m.position.set(ball.x, (floorAt(d) ?? 0) + ball.r, -d);
      m.rotation.x = (d / ball.r) % (Math.PI * 2);
    });
    // camera
    const fd = this.focusD();
    this.camD += (fd - this.camD) * Math.min(1, dt * 3);
    const fy = floorAt(this.camD + 3) ?? 0;
    this.camY += (Math.max(0, fy) - this.camY) * Math.min(1, dt * 3);
    this.placeCamera();
    this.bursts.update(dt);
    this.splash.update(dt);
    s.bodies.forEach((b, i) => {
      const done = s.finishAt[i]! >= 0;
      this.views[i]!.render(b, dt, this.started ? alpha : 1, done && Math.hypot(b.vx, b.vz) < 0.5 ? 'idle' : null, isHeld(s.grab, i));
    });
  }

  isFinished() {
    return this.s.finished;
  }
  getResult() {
    return dashResult(this.s);
  }
  cpuView() {
    return this.s;
  }
  dispose(): void {
    this.flags.forEach((f) => AssetRegistry.disposeInstance(f));
    this.own.geo.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
    this.bursts.dispose();
    this.splash.dispose();
    this.root.removeFromParent();
  }
}

export const obstacleDash: MinigameDef = {
  id: 'obstacle-dash',
  title: 'Pista Maluca',
  formats: ['ffa'],
  instructions:
    'Corrida até a linha de chegada! Atravesse os troncos que giram (caiu na gosma? suba pela rampa), pule as barras giratórias, desvie dos pêndulos, passe pelas frestas das paredes e suba a rampa escorregadia fugindo das bolas. Pular demais deixa você mais lento!',
  controls: { move: 'correr', a: 'pular', c: 'agarrar' },
  durationSec: 60,
  edgeArrows: true,
  assets: ['Goal_Flag'],
  create: (ctx) => new ObstacleDash(ctx),
  cpuPolicy: (view, slot, d, rng) => dashCpu(view as DashState, slot, d, rng),
  simulate: skillSimulate,
};

registerMinigame(obstacleDash);
