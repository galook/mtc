import * as THREE from 'three/webgpu';
import type { Solids } from '../ride/solids';
import type { Sample } from '../sim';
import { nearest, type RoadPath } from '../world/road';
import { directing, shotAt, Track, type Plan, type Shot } from './director';
import type { Rig } from './rig';
import { P as LOOK } from './post';
import { Sight, type P3, type Tree } from './sight';
import { fallen, Posts, type Moment } from './tripods';
import { toWorld } from './view';

export type CamMode = 'chase' | 'rider' | 'roadside' | 'drone' | 'orbit' | 'replay';
/** What the cameras need to know once the bike is down: how it slides, where the rider went, and how hard the picture shakes. */
export interface Fall { t: number; vx: number; vy: number; shake: number; rider: { x: number; y: number; z: number } | null }
/** The parts of a simulation the cameras read to plan ahead. */
export interface Film { solids: Solids | null; samples: Sample[]; road: RoadPath; corner: { start: number; end: number; apex: number; left: boolean }; crashAt: number }
const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x)), turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), DEG = 180 / Math.PI;
/** `x` follows something that went evenly from `was` to `to` since the last picture, with a lag of 1 / `r` seconds. Simply closing a part of the gap lags by a different amount after every long or short picture, and then the bike trembles in the frame. */
const trail = (x: number, was: number, to: number, r: number, dt: number) => { const lag = (to - was) / (r * dt); return to - lag + (x - was + lag) * Math.exp(-r * dt); };
/** Eyes a little behind where they really are, so that bars, dash and mirrors fit in the picture; metres from the base of the neck. */
const EYE = [-0.02, 0.2] as const;

/** Moves the picture-taking camera. All positions are in the z-up world frame until the last step. */
export class Cameras {
  /** True inside a building, see world/walls.ts */ inside: ((x: number, y: number, z: number) => boolean) | null = null;
  mode: CamMode = 'chase'; yaw = 0; orbit = { a: 2.4, e: 0.22, d: 5.2 };
  private init = false; private hdg = 0; private vz = 0; private at = new THREE.Vector3(); private near = 1; private leaf = 1; /** How far an impact had turned the camera in the last picture */ private shook = new THREE.Vector3(); /** Where the bike, its heading and its lean were in the last picture */ private led = { at: new THREE.Vector3(), f: 0, lean: 0 }; private roll = 0; private wide = 0; private face = 0; private lift = 0; private gaze = 0; private tilt = 0; private head = new THREE.Quaternion();
  private trees: Tree[] = []; private around: Tree[] | null = null; private near0 = new THREE.Vector3(1e9, 1e9, 0); private dodge = 0; private side2 = 0; private side3 = 1; private close = 1; private aim = 0; private both = 0; private pick = 0; private two = false; /** Seconds without seeing either, and how many of them before the camera goes over to the other one */ private blind = 0; private patience = 1.2;
  private sight: Sight | null = null; private spots0: Tree[] = []; private road: RoadPath | null = null; private spots: Posts | null = null; private bend = { start: 0, end: 0 };
  // what is being played: where the bike is along the road, the fall if there is one, and the cut film
  private film_: { samples: Sample[]; n: number; fall: { from: number; at: P3 }[] | null; /** The bike has come to rest in a live ride */ still: boolean; shots: Shot[] | null; track: Track | null; calm: boolean; /** The cuts being planned */ work?: Generator<void, Plan>; far?: number } | null = null; private T = 0; private station = -1; private shot: Shot | null = null; private stood: P3 | null = null;
  constructor(private cam: THREE.PerspectiveCamera, private height: (x: number, y: number) => number) {}

  /** Learn the bend and what stands around it. Where to film from is worked out when a view first asks for it. */
  place(r: RoadPath, start: number, end: number, spots: Tree[] = []) {
    this.trees = spots.filter((t) => t.r > 0.5); this.around = null; this.spots0 = spots; this.sight = null; this.road = r; this.bend = { start, end }; this.spots = null; this.film_ = null; this.station = -1;
  }
  private get posts() { return (this.spots ??= new Posts(this.road!, this.bend.start, this.bend.end, this.sight!)); }
  cut() { this.init = false; }
  /** The kind of picture on screen now, which in the replay is the shot that is running. */
  get showing(): string { return this.mode === 'replay' ? (this.shot?.kind ?? 'chase') : this.mode; }

  /** Say what is being played, before every update. `live` rides are still being ridden, so nothing about their future is known. */
  film(f: Film, T: number, live: boolean, calm: boolean) {
    const sm = f.samples, n = live ? -1 : sm.length; if (!sm.length || !this.road) return; this.T = T; this.sight ??= new Sight(this.height, this.spots0, this.inside, f.solids);
    if (!this.film_ || this.film_.samples !== sm || this.film_.n !== n || this.film_.calm !== calm) this.film_ = { samples: sm, n, fall: null, still: false, shots: null, track: null, calm };
    let a = 0, b = sm.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (sm[m].t <= T) a = m; else b = m; } const q = sm[a], down = f.crashAt > 0 && q.pose[15] > 0;
    if (!down) this.station = q.s / f.road.ds; else if (this.station < 0 || !this.init) this.station = (sm.find((p) => p.pose[15] > 0) ?? q).s / f.road.ds;
    // the chosen bend is worked out on its first picture, not when someone picks the view, and the rest of the road a piece at a time
    const until = performance.now() + (this.mode === 'replay' ? 9 : 3), D = f.road.ds, ahead = live ? this.station + 200 / D : sm[sm.length - 1].s / D; this.posts.ready(this.station, this.mode === 'roadside' ? ahead : this.station, until);
    if (this.mode === 'roadside' && f.crashAt > 0 && !this.film_.fall) this.film_.fall = this.after(f, live);
    // where the bike stops in a live ride was a guess, so once it lies still, look again whether it can be seen
    if (this.mode === 'roadside' && live && down && !this.film_.still && this.film_.fall?.length && q.v < 0.5 && T > f.crashAt + 1) { this.film_.still = true; const l = this.film_.fall, now = l[l.length - 1].at, at = fallen(new Track(f, this.sight).moments(T - 0.2, T), this.sight, now)[0].at; const bike = (e: P3) => this.shows(e, [q.pose[0], q.pose[1], q.pose[2] + 0.2]), man = (e: P3) => (q.body ? this.shows(e, [q.body[0], q.body[1], q.body[2] + 0.2]) : 0); if (at !== now && Math.max(bike(at), man(at)) > Math.min(0.5, Math.max(bike(now), man(now)))) { l.push({ from: T, at }); this.cut(); this.aim = this.pick = man(at) > bike(at) + 0.2 ? 1 : 0; } /* a bike far down the slope may be out of sight from everywhere: then stay with the rider */ }
    if (!live && !this.film_.shots) this.plan(f, until);
  }
  /** Works on the cuts of the replay until the clock says so. They take up to half a second, so it is done as soon as the ride is known and a little with every picture. Until then the replay follows from behind. */
  private plan(f: Film, until: number) {
    const F = this.film_!, sm = f.samples, D = f.road.ds, a = sm[0].s / D, b = (F.far ??= sm.reduce((m, p) => Math.max(m, p.s), 0) / D), late = () => performance.now() > until; while (this.posts.ready(a, b, until)) if (late()) return;
    F.work ??= directing(f, this.sight!, this.posts.pods(a, b), F.calm); for (;;) { const r = F.work.next(); if (r.done) { F.shots = r.value.shots; F.track = r.value.track; return; } if (late()) return; }
  }
  /** Whether the replay knows its cuts. */
  get planned() { return !!this.film_?.shots; }
  /** After a crash the bike leaves the road, so the tripod may have to move. While the ride is still going on nobody knows where the bike will stop, and its speed gives a guess. */
  private after(f: Film, live: boolean): { from: number; at: P3 }[] {
    const sm = f.samples, i = sm.findIndex((q) => q.pose[15] > 0), s = this.sight!; if (i < 0) return []; const now = this.leg(sm[i].s / f.road.ds); if (!live) return fallen((this.film_!.track ??= new Track(f, s)).moments(sm[i].t, sm[sm.length - 1].t), s, now);
    const a = sm[Math.max(0, i - 6)], b = sm[i], h = b.t - a.t || 1, vx = (b.pose[0] - a.pose[0]) / h, vy = (b.pose[1] - a.pose[1]) / h, v = Math.hypot(vx, vy), stop = v / 6, way: Moment[] = []; for (let t = 0; t < stop + 1.5; t += 0.2) { const u = Math.min(t, stop), k = u - (u * u) / (2 * stop || 1), x = b.pose[0] + vx * k, y = b.pose[1] + vy * k; way.push({ t: b.t + t, v: v * (1 - u / (stop || 1)), marks: [[x, y, s.ground(x, y) + 0.35]] }); } return fallen(way, s, now);
  }
  private leg(i: number): P3 { return this.posts.at(i); }

  /** After a crash among trees: how far to swing round, and whether to come closer, so that nothing stands between the camera and the bike or its rider. */
  private swing(at: THREE.Vector3, h: number, d: number, down: P3[], high = 1.9): number {
    if (!this.around || Math.hypot(at.x - this.near0.x, at.y - this.near0.y) > 25) { this.near0.copy(at); this.around = this.trees.filter((t) => Math.hypot(t.x - at.x, t.y - at.y) < 45); }
    let best = 0, bs = 1e9, near = 1; for (const q of [1, 0.55]) for (const a of [0, 0.4, -0.4, 0.8, -0.8, 1.25, -1.25, 1.75, -1.75, 2.4, -2.4, Math.PI]) {
      const ex = -Math.cos(h + a) * d * q, ey = -Math.sin(h + a) * d * q; let s = Math.abs(a) * 0.2 + Math.abs(turn(a - this.dodge)) * 0.25 + (Math.abs(a - this.side2) < 0.01 && q === this.side3 ? -0.6 : 0) + (q < 1 ? 0.6 : 0); // staying put beats a slightly better place
      for (const t of this.around) { const f = cl(((t.x - at.x) * ex + (t.y - at.y) * ey) / (d * d * q * q), 0, 1), gap = Math.hypot(at.x + ex * f - t.x, at.y + ey * f - t.y) - t.r - 0.3; if (gap < 0) s += f < 0.08 ? 0.3 : 1 + f - gap * 0.3; }
      const g = this.height(at.x + ex, at.y + ey) - at.z; if (g > 1) s += g * 0.4; if (this.sight) { const e: P3 = [at.x + ex, at.y + ey, Math.max(at.z + high, at.z + g + 0.55)]; const v = down.map((p) => this.shows(e, p)); s += 1.9 * (1 - Math.max(...v)) + 0.9 * (1 - Math.min(...v)); if (down[1]) s += 1.6 * cl(this.fit(e, down[0], down[1]).need / 0.5 - 1, 0, 1); } if (s < bs) { bs = s; best = a; near = q; } }
    this.side3 = near;
    return (this.side2 = best);
  }

  /** How much of a bike or a rider lying at `p` can be seen, judged at three heights because the band of a guardrail hides only one of them. */
  private shows(e: P3, p: P3): number { const s = this.sight; return s ? (s.clear(e, [p[0], p[1], p[2] - 0.2]) + s.clear(e, [p[0], p[1], p[2] + 0.1]) + s.clear(e, [p[0], p[1], p[2] + 0.45])) / 3 : 1; }
  /** Which way to look from `e` to have both places in the picture, and how wide the lens has to be for it (tangent of half its angle). */
  private fit(e: P3, a: P3, b: P3): { look: THREE.Vector3; need: number } {
    const A = new THREE.Vector3(a[0] - e[0], a[1] - e[1], a[2] - e[2]), B = new THREE.Vector3(b[0] - e[0], b[1] - e[1], b[2] - e[2]), la = Math.max(1, A.length()), lb = Math.max(1, B.length()), look = A.clone().divideScalar(la).add(B.clone().divideScalar(lb)); if (look.length() < 0.3) return { look, need: 9 }; look.normalize();
    const side = new THREE.Vector3(look.y, -look.x, 0).normalize(), up = side.clone().cross(look); let need = 0; for (const [v, l] of [[A, la], [B, lb]] as const) { const f = Math.max(0.05, v.dot(look)); need = Math.max(need, (Math.abs(v.dot(side)) / f + 0.7 / l) / this.cam.aspect, Math.abs(v.dot(up)) / f + 0.7 / l); } return { look, need: need / 0.68 };
  }

  update(rig: Rig, speed: number, dt: number, fall: Fall | null = null) {
    // the replay picks a view of its own; a ride that is still going on is followed from behind
    let mode = this.mode; const F = this.film_; if (mode === 'replay') { const s = F?.shots ? shotAt(F.shots, this.T) : null; if (s !== this.shot) { this.shot = s; this.init = false; } mode = !s ? 'chase' : s.kind === 'helmet' ? 'rider' : 'replay'; } else this.shot = null;
    // a bike on its side spins, so then the camera follows where it slides instead of where it points
    const k = rig.k, R = k.R, f = !fall ? Math.atan2(R[3], R[0]) : Math.hypot(fall.vx, fall.vy) > 3.5 || !this.init ? Math.atan2(fall.vy, fall.vx) : this.hdg, lean = Math.atan2(R[7], R[8]), b = rig.at, P = new THREE.Vector3(), T = new THREE.Vector3(), cam = this.cam; let fov = 52, roll = 0; if (!this.init) { this.hdg = this.face = f; this.wide = fall ? 1 : 0; this.roll = 0; }
    const e = (r: number) => (this.init ? 1 - Math.exp(-dt * r) : 1); const ran = this.init && dt > 0, was = this.led; if (!ran) { was.f = f; was.lean = cl(lean, -1, 1); } const h0 = this.hdg + turn(was.f - this.hdg); this.hdg = ran ? turn(trail(this.hdg, h0, h0 + turn(f - was.f), fall ? 2.2 : 4.2, dt)) : f; this.face += turn(f - this.face) * (fall ? e(2.2) : 1);
    this.wide += ((fall ? 1 : 0) - this.wide) * e(2.5); if (!fall) { this.aim = this.both = this.pick = this.blind = 0; this.patience = 1.2; this.two = false; } const mid = b.clone(), gap = fall?.rider ? Math.hypot(fall.rider.x - b.x, fall.rider.y - b.y) : 0; if (fall?.rider) mid.lerp(new THREE.Vector3(fall.rider.x, fall.rider.y, fall.rider.z), 0.42 * this.wide * cl(1.6 - gap / 14, 0, 1) * (1 - this.aim) + 0.95 * this.aim); const z = this.at.z, bank = cl(lean, -1, 1); if (ran) { for (const c of ['x', 'y', 'z'] as const) this.at[c] = trail(this.at[c], was.at[c], mid[c], 32, dt); this.vz = trail(this.vz, z, this.at.z, 7, dt); this.roll = trail(this.roll, was.lean, bank, 6, dt); } else { this.at.copy(mid); this.vz = mid.z; this.roll = bank; } was.at.copy(mid); was.f = f; was.lean = bank; rig.firstPerson(mode === 'rider');
    // in a narrow street the camera comes closer, or higher when it looks from above, instead of standing inside a house
    const free = (put: (f: number) => void) => { let f = 1; for (; this.inside && f > 0.2; f -= 0.1) { put(f); let ok = true; for (let q = 3; q <= 13 && ok; q++) { const g = q / 12; if (this.inside(this.at.x + (P.x - this.at.x) * g, this.at.y + (P.y - this.at.y) * g, this.at.z + 0.3 + (P.z - this.at.z - 0.3) * g)) ok = false; } if (ok) break; } this.near = Math.min(f, this.near + (f - this.near) * e(2.5));
      // and under overhanging trees: smoothly, and slow to back off again, so that it does not pump in and out along a row of them
      let g = 1; if (this.sight && mode !== 'orbit' && !fall) { const to = [b.x, b.y, b.z + 0.3], sees = [1, 0.8, 0.62, 0.46, 0.32].find((q) => { put(q); return this.sight!.clear([P.x, P.y, P.z], to) > 0.6; }); g = sees ?? 1; } this.leaf += (g - this.leaf) * e(g < this.leaf ? 5 : 0.7); put(Math.min(this.near, this.leaf)); };
    const clear = (p: THREE.Vector3, h = 0.55) => { const g = this.height(p.x, p.y) + h; if (p.z < g) p.z = g; };
    // once bike and rider lie apart, turn and widen the picture so that it holds both; if it cannot, look at the one that is not behind the leaves
    const either = (wide: number) => {
      if (!fall?.rider) return; const e0: P3 = [P.x, P.y, P.z], B: P3 = [b.x, b.y, b.z + 0.2], M: P3 = [fall.rider.x, fall.rider.y, fall.rider.z + 0.2], bike = this.shows(e0, B), J = rig.joints, s = this.sight, man = s ? [2, 4, 9, 15].reduce((v, j) => v + s.clear(e0, [J[j * 3], J[j * 3 + 1], J[j * 3 + 2]]), 0) / 4 : 1 /* chest, head and knees: a rail may hide the hips and nothing else */;
      const seen = this.pick ? man : bike; if (!this.init) this.pick = man > bike + 0.2 ? 1 : 0; else if (seen < 0.55 && Math.max(bike, man) > seen + 0.35) this.pick = 1 - this.pick;
      // far apart, neither may be in sight from here: after a moment go over to the other one, unless that is hidden even more, and wait longer before each further try
      this.blind = Math.max(bike, man) < 0.35 ? this.blind + dt : 0; if (this.blind > this.patience && (this.pick ? bike >= man : man >= bike)) { this.pick = 1 - this.pick; this.blind = 0; this.patience *= 2.5; } this.aim += (this.pick - this.aim) * e(2.5);
      const q = this.fit(e0, B, M); this.two = q.need < (this.two ? wide * 1.12 : wide * 0.95) && Math.min(bike, man) > (this.two ? 0.5 : 0.65); this.both += ((this.two ? 1 : 0) - this.both) * e(2.5); const d = P.distanceTo(T), one = new THREE.Vector3(...B).lerp(new THREE.Vector3(...M), this.aim).sub(P).normalize(), w = this.wide;
      T.sub(P).divideScalar(d || 1).lerp(one.lerp(q.look, this.both).normalize(), w).normalize().multiplyScalar(d).add(P); const t = Math.tan(fov / 2 / DEG); fov = 2 * Math.atan(t + (Math.max(t, Math.min(q.need, wide * 1.12)) - t) * w * this.both) * DEG;
    };
    // a narrow picture, as on a phone held upright, needs a wider lens
    const narrow = (a: number) => 2 * Math.atan(Math.tan(a / 2 / DEG) * cl(1.15 / cam.aspect, 1, 1.7)) * DEG;
    // after a fall the camera walks round to where it sees them
    const round = (h: number, d: number, high: number) => { if (!fall) { this.side2 = this.dodge = 0; this.side3 = this.close = 1; return; } this.dodge += turn(this.swing(this.at, h, d, [[b.x, b.y, b.z + 0.2], ...(fall.rider ? [[fall.rider.x, fall.rider.y, fall.rider.z + 0.2] as P3] : [])], high) - this.dodge) * e(2.6); this.close += (this.side3 - this.close) * e(2.6); };
    if (mode === 'rider') fov = this.helmet(rig, f, lean, fall, e);
    else {
      if (mode === 'chase') { let d = 4.3 + speed * 0.035 + this.wide * (0.9 + cl(gap * 0.55, 0, 5) * (1 - this.aim)); round(this.hdg + this.yaw, d, 1.77 + cl(gap * 0.12, 0, 1.2)); d *= this.close; const h = this.hdg + this.yaw + this.dodge; free((q) => { P.set(this.at.x - Math.cos(h) * d * q, this.at.y - Math.sin(h) * d * q, this.vz + 1.02 + this.wide * (0.75 + cl(gap * 0.12, 0, 1.2))); clear(P); }); const lead = 1.2 * (1 - this.wide); T.set(this.at.x + Math.cos(this.hdg) * lead, this.at.y + Math.sin(this.hdg) * lead, this.at.z + 0.36);
        fov = 50 + cl(speed * 0.35, 0, 10); fov += (narrow(fov) - fov) * this.wide * this.aim; either(0.66); roll = this.roll * 0.12; }
      else if (mode === 'orbit') { const o = this.orbit, a = o.a + this.face; free((q) => { P.set(b.x + Math.cos(a) * Math.cos(o.e) * o.d * q, b.y + Math.sin(a) * Math.cos(o.e) * o.d * q, b.z + 0.1 + Math.sin(o.e) * o.d * q); clear(P, 0.25); }); T.set(b.x, b.y, b.z + 0.1); fov = 42; }
      else if (mode === 'drone') { round(this.hdg + 0.35, 13, 9.5); const h = this.hdg + 0.35 + this.dodge, d = 13 * this.close; free((q) => { P.set(this.at.x - Math.cos(h) * d * q, this.at.y - Math.sin(h) * d * q, this.vz + 9.5 + (1 - q) * 5); clear(P, 3); }); T.set(this.at.x + Math.cos(this.hdg) * 4, this.at.y + Math.sin(this.hdg) * 4, this.at.z); fov = 48; either(0.66); }
      else if (mode === 'replay') { const q = F!.track!.frame(this.shot!, this.T); if (q) { P.set(...q.eye); T.set(...q.at); fov = narrow(q.fov); roll = q.roll; } }
      else {
        if (this.station < 0 && this.road) this.station = nearest(this.road, b.x, b.y, -1, { i: 0, t: 0, d: 0, dist: 0 }).i; const away = F?.fall?.findLast((l) => this.T >= l.from)?.at, at = away ?? (this.road ? this.leg(this.station) : null); if (at !== this.stood) { this.stood = at; this.lift = 0; }
        P.set(...(at ?? ([this.at.x, this.at.y, this.at.z + 3] as P3))); T.copy(this.at); T.z += 0.18;
        // raise the tripod when the ground hides the bike
        let up = 0; for (; up < 9; up += 0.5) { let ok = true; for (let q = 1; q < 14 && ok; q++) { const g = q / 14; if (this.height(P.x + (T.x - P.x) * g, P.y + (T.y - P.y) * g) + 0.25 > P.z + up + (T.z - 0.1 - P.z - up) * g) ok = false; } if (ok) break; } this.lift += (up - this.lift) * e(2.5); P.z += this.lift;
        const d = P.distanceTo(T), q = away && F?.track ? F.track.frame({ kind: 'fallen', from: 0, to: 0, at: away }, this.T) : null; if (q) { P.set(...q.eye); T.set(...q.at); fov = narrow(q.fov); } else fov = narrow(cl(2 * Math.atan((2.6 + this.wide * cl(gap * 0.45, 0, 4) * (1 - this.aim)) / Math.max(3, d)) * DEG, 6, 58)); either(0.66); }
      toWorld(P.x, P.y, P.z, cam.position); cam.up.set(0, 1, 0); cam.lookAt(toWorld(T.x, T.y, T.z)); if (roll) cam.rotateZ(-roll);
    }
    // an impact shakes the picture; the motion blur is told, because a smear in all directions at once only hides what happened
    const s = fall && fall.shake > 0.004 && mode !== 'orbit' ? fall.shake * { chase: 0.02, rider: 0.03, roadside: 0.009, drone: 0.006, replay: 0.009 }[mode] * (fov / 52) : 0, t = fall?.t ?? 0, jolt = new THREE.Vector3(s * (Math.sin(t * 71) + 0.5 * Math.sin(t * 113 + 1)), s * 0.7 * Math.sin(t * 59 + 2), s * 0.8 * Math.sin(t * 47 + 4));
    if (s) { cam.rotateX(jolt.x); cam.rotateY(jolt.y); cam.rotateZ(jolt.z); } if (this.init) LOOK.jolt.value.copy(jolt).sub(this.shook); else LOOK.jolt.value.set(0, 0, 0); this.shook.copy(jolt); LOOK.own.value = mode === 'rider' && !fall ? 1.3 : 0;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); } this.init = true;
  }

  /**
   * What the rider sees. The head turns into the corner and stays closer to upright than the bike,
   * as a rider's does; bumps, brake dive and quick twitches are left out of it, because those are
   * what makes people queasy. Returns the lens angle.
   */
  private helmet(rig: Rig, f: number, lean: number, fall: Fall | null, e: (r: number) => number): number {
    const cam = this.cam, m = rig.head.elements, j = rig.joints, calm = this.film_?.calm ?? false, slope = Math.asin(cl(rig.k.R[6], -1, 1)), into = cl(turn(Math.atan2(m[1], m[0]) - f) * 0.5, -0.28, 0.28) * (calm ? 0.5 : 1);
    this.gaze += (into - this.gaze) * e(3); this.tilt += (cl(slope, -0.3, 0.3) - this.tilt) * e(2.2); const down = this.tilt * 0.85 - 0.35, yaw = f + this.gaze, bank = cl(this.roll * (calm ? 0.12 : 0.4), -0.32, 0.32);
    const X = new THREE.Vector3(Math.cos(yaw) * Math.cos(down), Math.sin(yaw) * Math.cos(down), Math.sin(down)), side = new THREE.Vector3(-Math.sin(yaw), Math.cos(yaw), 0), up = X.clone().cross(side).applyAxisAngle(X, bank);
    // the eyes hang on the neck, so bars and screen keep still in front of them
    const R = rig.k.R, o = new THREE.Vector3(j[9] + R[0] * EYE[0] + R[2] * EYE[1], j[10] + R[3] * EYE[0] + R[5] * EYE[1], j[11] + R[6] * EYE[0] + R[8] * EYE[1]);
    if (fall) { const h = rig.head; X.set(m[0], m[1], m[2]).addScaledVector(new THREE.Vector3(m[8], m[9], m[10]), -0.2).normalize(); up.set(m[8], m[9], m[10]); if (calm) { X.z = cl(X.z, -0.5, 0.2); up.set(0, 0, 1); } o.set(0.62, 0, 1.6).applyMatrix4(h); const g = this.height(o.x, o.y) + 0.16; if (o.z < g) o.z = g; }
    toWorld(o.x, o.y, o.z, cam.position); toWorld(up.x, up.y, up.z, cam.up); cam.lookAt(toWorld(o.x + X.x, o.y + X.y, o.z + X.z)); cam.up.set(0, 1, 0);
    // a tumbling head is followed slowly
    if (fall) { this.head.slerp(cam.quaternion, e(calm ? 1.2 : 3.2)); cam.quaternion.copy(this.head); } else this.head.copy(cam.quaternion);
    return cl(2 * Math.atan(1.22 / cam.aspect) * DEG, 74, 96);
  }
}
