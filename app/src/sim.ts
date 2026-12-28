import { Autopilot, planLine, type Line } from './physics/autopilot';
import { Bike, D, type Controls } from './physics/bike';
import type { Conditions } from './physics/conditions';
import { fullTurn, GRIP, Steady } from './physics/steady';
import type { Surface } from './physics/surface';
import { r1200gs, type BikeParams } from './physics/params';
import { Ragdoll, ridingJoints } from './ride/body';
import type { Ridden } from './ride/ride';
import { Barrier, type Solids } from './ride/solids';
import { RUB, Wreck, type Rub } from './ride/wreck';
import { findCorner, nearest, type RoadPath } from './world/road';
import { RoadSurface, type HeightFn } from './world/surface';

/** Keys are on or off; this builds the push up and lets it go the way hands would. */
export const keyPush = (now: number, want: number, dt: number) => { const up = want * now >= 0 && Math.abs(want) > Math.abs(now), r = dt * (up ? 3 : 5); return now + Math.max(-r, Math.min(r, want - now)); };
export type Mode = 'auto' | 'assist' | 'raw';
/** How much is ridden: from a little before the chosen bend to just after it, or all of the road that is built. */
export type Extent = 'bend' | 'road';
export type Outcome = 'riding' | 'made it' | 'low-side: front tyre let go' | 'low-side: rear tyre let go' | 'high-side' | 'grounded a hard part and fell' | 'ran off the road' | 'stopped' | 'fell';
export interface PlayerInput { steer: number; throttle: number; brake: number; rear: number; hang: number }
export interface Sample { t: number; s: number; d: number; v: number; lean: number; tq: number; steer: number; useF: number; useR: number; fzF: number; fzR: number; ax: number; ay: number; peak: number; thr: number; brk: number; scr: number; gear: number; rpm: number; pose: Float32Array; body: Float32Array | null; /** Loose parts, see PN in ride/wreck.ts */ bits: Float32Array | null; /** Everything rubbing on the ground */ rubs: Rub[] }
const NONE: Rub[] = [];
/** Assisted riding: speed across the road at a full push [m/s], how quickly it is there [m/s2], how far from the edge of the asphalt it stops [m], how far ahead it looks [s], and how long a lean takes to build up [s]. */
const ACROSS = 4, QUICK = 6, EDGE = 1.1, SEE = 0.5, LATE = 0.22;
/** What a player's bike survives: how much of its speed something solid may take or turn aside within a moment [m/s], and how far from the asphalt the ride goes on [m]. */
const TOUGH = 6, ASTRAY = 40;

/** Bike parameters after applying what the user changed. */
export function applyConditions(c: Conditions): BikeParams {
  const p = r1200gs(), d = c.riderMass - 72;
  p.m.rider += d * 0.47; p.m.main += d * 0.53 + c.luggage; p.riderLowerMass += d * 0.53;
  if (c.luggage) p.p.mainCg = [p.p.mainCg[0] - (c.luggage * 0.55) / p.m.main, p.p.mainCg[1] + (c.luggage * 0.4) / p.m.main];
  // weight behind the rear axle makes the bike answer the bars more sharply at speed: with an unladen rider's grip on them it would weave until it fell
  if (p.gains) p.gains = p.gains.map(([v, P, ...rest]) => [v, P * (1 - 0.005 * c.luggage), ...rest]);
  const f = Math.sqrt(2.5 / Math.max(1, c.pressure)); // softer carcass: longer relaxation, softer radially
  for (const t of [p.front, p.rear]) { t.radialK /= f * f; t.relax = t.relax.map((x) => x * f) as [number, number, number]; }
  p.aero.rho = 1.225 * (288 / (273 + c.airT));
  return p;
}

export class Simulation {
  bike!: Bike; surface: RoadSurface; line!: Line; auto!: Autopilot; corner; controls: Controls = { steer: 0, throttle: 0, brakeF: 0, brakeR: 0, hang: 0 };
  /** Takes effect at the next reset */ extent: Extent = 'bend'; /** Road sample where the ride counts as done */ finishIndex = 0; /** Seconds shown after that, while the bike is still up */ tail = 2.5;
  mode: Mode = 'auto'; input: PlayerInput = { steer: 0, throttle: 0, brake: 0, rear: 0, hang: 0 };
  outcome: Outcome = 'riding'; cause = ''; down = false; time = 0; samples: Sample[] = []; startIndex = 0; crashAt = -1; /** When everything had come to rest after a fall, -1 until then */ settledAt = -1; private calm = 0; private lying = 0; maxLean = 0; minGrip = 1; apexSpeed = 0;
  doll: Ragdoll | null = null; wreck: Wreck | null = null;
  /** Rails, stones and trees; without them the ground beside the road is empty */ solids: Solids | null = null; private barrier: Barrier | null = null;
  private acc = 0; private recAt = 0; private slipF = 0; private slipR = 0; private fired = 0; private prevLean = 0; private gustT = 0; private offT = 0; private reachedEnd = false; private slideSide = 0; private steady = new Steady(); private place = { at: 0, rate: 0 }; private still = 0; private blow = 0;
  constructor(public road: RoadPath, ground: HeightFn, public c: Conditions, public cornerAt: number) {
    this.corner = findCorner(road, cornerAt, 12); this.surface = new RoadSurface(road, ground, c); this.reset();
  }
  reset() {
    const c = this.c; this.surface.refresh();
    const own = this.mode !== 'auto', road = this.surface; this.bike = new Bike(applyConditions(c), own ? this.sticky : road); const b = this.bike; b.abs = c.abs; b.tc = c.tc; this.barrier = this.solids ? new Barrier(this.solids, own) : null; this.steady.reset(); b.outside = own ? (q) => { this.barrier?.push(q); if (q.riderOn) this.steady.push(q); } : this.barrier?.push ?? null;
    this.line = planLine(this.road, c, this.corner); this.auto = new Autopilot(this.line, c);
    // set off about 110 m before the bend, from a spot where the road is nearly straight
    const ds = this.road.ds, L = this.line, st = this.corner.start, clear = Math.round(12 / ds); let bi = Math.max(4, st - Math.round(60 / ds)), bs = 1e9;
    for (let i = Math.max(4, st - Math.round(190 / ds)); i <= st - Math.round(22 / ds); i++) { let a = 0; for (let k = 0; k <= clear; k++) a = Math.max(a, Math.abs(L.k[i + k]) * L.v[i + k] ** 2); const far = (st - i) * ds, q = a + Math.abs(far - 110) * 0.006 + Math.max(0, 50 - far) * 0.03; if (q < bs) { bs = q; bi = i; } }
    this.finishIndex = Math.min(this.corner.end + 12, this.road.n - 5); this.tail = 2.5;
    if (this.extent === 'road') {
      // Set off where the road is straight, close to its beginning but with road behind the bike for the camera. Stop with room for the last second.
      const lo = Math.round(14 / ds); bs = 1e9; let far = bi;
      for (let i = lo; i <= Math.min(bi, lo + Math.round(120 / ds)); i++) { let a = 0; for (let k = 0; k <= clear; k++) a = Math.max(a, Math.abs(L.k[i + k]) * L.v[i + k] ** 2); const q = a + (i - lo) * ds * 0.012; if (q < bs) { bs = q; far = i; } }
      bi = far; this.finishIndex = Math.max(this.finishIndex, this.road.n - Math.round(32 / ds)); this.tail = 1;
    }
    this.startIndex = bi; const v0 = Math.min(L.v[bi], Math.sqrt(0.9 / Math.max(1e-5, ...Array.from(L.k.slice(bi, bi + clear), Math.abs)))); for (let i = bi; i < L.n; i++) { const m = Math.sqrt(v0 * v0 + 2 * 2.4 * (i - bi) * ds); if (m >= L.v[i]) break; L.v[i] = m; }
    const i = this.startIndex, l = this.line, z = this.surface.height(l.x[i], l.y[i]), r = this.road, pitch = Math.atan2(r.z[Math.min(r.n - 1, i + 2)] - r.z[Math.max(0, i - 2)], 4 * r.ds);
    b.reset(l.x[i], l.y[i], z, l.hdg[i], l.v[i], pitch); this.auto.reset(b); this.auto.at(i); this.surface.at(i);
    this.outcome = 'riding'; this.cause = ''; this.down = false; this.doll = this.wreck = null; this.time = 0; this.samples = []; this.acc = this.recAt = this.slipF = this.slipR = this.fired = this.offT = 0; this.crashAt = this.settledAt = -1; this.calm = this.lying = 0; this.maxLean = 0; this.minGrip = 1; this.reachedEnd = false; this.apexSpeed = l.v[this.corner.apex]; this.prevLean = 0; this.slideSide = this.gustT = 0; this.place = { at: 0, rate: 0 }; this.still = this.blow = this.offAt = 0; this.leftAt = -1;
    this.controls = { steer: 0, throttle: 0, brakeF: 0, brakeR: 0, hang: 0 };
  }
  /** Ground height for things that have come off. Looks near the last answer first, and everywhere once that is off the road. */
  private footing() { const at = { i: 0, t: 0, d: 0, dist: 0 }, r = this.road; let hint = this.auto.near.i; return (x: number, y: number) => { let n = nearest(r, x, y, hint, at); if (n.dist > r.hw[n.i]) n = nearest(r, x, y, -1, at); hint = n.i; return this.surface.height(x, y, hint); }; }
  /** Takes over a ride that was worked out elsewhere, as if it had been ridden here. */
  adopt(r: Ridden) {
    this.mode = 'auto'; this.extent = r.extent; this.samples = r.samples; this.outcome = r.outcome; this.cause = r.cause; this.down = r.down; this.time = r.time; this.crashAt = r.crashAt; this.settledAt = r.settledAt; this.maxLean = r.maxLean; this.apexSpeed = r.apexSpeed;
    this.startIndex = r.startIndex; this.finishIndex = r.finishIndex; this.tail = r.tail; this.line = r.line; this.reachedEnd = r.outcome === 'made it'; this.doll = null; this.wreck = r.wreck && Object.assign(Object.create(Wreck.prototype) as Wreck, r.wreck);
  }
  /** How fast the brakes come off once released [m/s3]; the braking cues allow for it */ readonly letGo = 60;
  /** The road as a player's tyres feel it */ private sticky: Surface = { sample: (x, y, v, o) => { this.surface.sample(x, y, v, o); o.peak *= GRIP; o.slide *= GRIP; return o; } };
  get station() { return (this.auto.near.i + this.auto.near.t) * this.road.ds; }

  /** When a player left the asphalt for more than a moment, -1 if not. The ride goes on, but its time counts for nothing. */ leftAt = -1; private offAt = 0;
  /** Time asked for so far. `time` moves in whole milliseconds, and a picture drawn by that has the bike 2 cm too far back or forward at 80 km/h. */
  get clock() { return this.time + this.acc; }
  advance(dtReal: number) { this.acc += Math.min(0.06, dtReal); const h = 0.001; while (this.acc >= h) { this.tick(h); this.acc -= h; } }

  tick(h: number) {
    const b = this.bike, c = this.c, I = this.input, out = this.controls;
    this.time += h;
    // wind direction is where it comes from, clockwise from north; gusts are slow noise
    this.gustT += h; const g = 1 + c.gust * (0.6 * Math.sin(this.gustT * 1.7) + 0.5 * Math.sin(this.gustT * 4.3 + 1) + 0.35 * Math.sin(this.gustT * 9.1 + 2)), ws = (c.windSpeed / 3.6) * g, wa = (c.windFrom * Math.PI) / 180;
    b.wind = [-Math.sin(wa) * ws, -Math.cos(wa) * ws, 0];
    if (this.down) { out.steer = out.throttle = out.brakeF = out.brakeR = 0; }
    else if (this.mode === 'auto') this.auto.update(b, h, out);
    else {
      const A = this.auto, v = b.speed, full = fullTurn(v, A.line.mu, c.maxLean); A.steerTarget(b, h); /* keeps the position on the road up to date */ if (A.near.dist > 14) A.at(-1); // far off: look for the road everywhere
      // the brake key held at a standstill rolls the bike backwards, and with no key at all a foot goes down
      const S = this.steady, slow = v < 0.6; this.still = slow ? this.still + h : 0; if (I.throttle > 0.15 || !(I.brake > 0)) S.back = false; else if (this.still > 0.35) S.back = true;
      out.steer = S.update(b, this.mode === 'assist' && !S.back ? this.follow(h, full) : -I.steer * full, h);
      const at = (now: number, to: number) => now + (to - now) * Math.min(1, h * 12); out.throttle = at(out.throttle, I.throttle); out.brakeF = at(out.brakeF, S.back ? 0 : slow && I.throttle < 0.05 ? Math.max(0.3, I.brake) : I.brake); out.brakeR = at(out.brakeR, S.back ? 0 : Math.max(I.rear, I.brake * 0.35));
      out.hang = I.hang ? I.hang * c.hang * -1 : -Math.max(-1, Math.min(1, b.lean / 0.6)) * c.hang;
    }
    b.step(h, out);
    this.judge(h);
    if (this.down) {
      // the rider leaves the bike with its motion at that instant and tumbles from there
      if (!this.doll) this.doll = new Ragdoll(ridingJoints(b, b.hang), b, this.footing(), this.outcome === 'high-side', this.c.surface === 'gravel' ? 0.75 : this.c.water > 0.1 ? 0.45 : 0.62);
      this.doll.solids = this.solids; this.doll.tick(h, b);
      if (!this.wreck) { const loose = this.c.surface === 'gravel'; this.wreck = new Wreck(this.footing(), (x, y) => loose || !this.surface.onRoad(x, y), this.time + b.pos[0]); }
      this.wreck.solids = this.solids; this.wreck.tick(h, this.time, b, this.barrier?.hits); this.settle(h);
    }
    if (this.time >= this.recAt) { this.recAt += 1 / 60; this.record(); }
  }

  /**
   * Assisted: the turn [rad/s] that keeps the bike on the road where it is, and moves it across while a steering key is held, up to just short of the edges.
   * It steers for a place ahead, as people do. Following the line under the wheels would copy every kink of the map's road into the lean.
   */
  private follow(h: number, full: number) {
    const A = this.auto, L = A.line, p = this.place, b = this.bike, v = Math.max(2, b.speed), i = A.near.i, key = this.input.steer; let lo = -99, hi = 99;
    // the narrowest place from here to a second ahead
    for (let j = Math.max(0, i - 2), e = Math.min(L.n - 1, i + Math.round(4 + v)); j <= e; j++) { const w = Math.max(0, this.road.hw[j] - EDGE), o = L.off[j]; lo = Math.max(lo, -w - o); hi = Math.min(hi, w - o); } lo = Math.min(0, lo); hi = Math.max(0, hi);
    const near = (room: number) => (room > 0 ? Math.min(Math.sqrt(QUICK * room), 4 * room) : 3 * room), rate = Math.max(-near(p.at - lo), Math.min(near(hi - p.at), -key * Math.min(ACROSS, v * 0.35))), push = Math.max(-QUICK, Math.min(QUICK, (rate - p.rate) * 9)); p.rate += push * h; p.at += p.rate * h;
    // a lean takes a moment to build up, so this steers from where the bike will be by then
    const w = b.u[5] * LATE, h0 = Math.atan2(b.u[1], b.u[0]), hd = h0 + w, on = b.speed * LATE, see = 2.5 + v * SEE, s = Math.min(L.n - 1.001, i + A.near.t + (see + on) / this.road.ds), j = Math.floor(s), f = s - j, q = p.at + (p.rate * (see + on)) / v, at = L.hdg[j];
    const x = L.x[j] + (L.x[j + 1] - L.x[j]) * f - Math.sin(at) * q - b.pos[0] - on * Math.cos(h0 + w / 2), y = L.y[j] + (L.y[j + 1] - L.y[j]) * f + Math.cos(at) * q - b.pos[1] - on * Math.sin(h0 + w / 2), turn = (2 * v * (y * Math.cos(hd) - x * Math.sin(hd))) / Math.max(4, x * x + y * y) + push / v;
    return b.speed < 0.5 ? 0 : Math.max(-full, Math.min(full, turn));
  }
  /** How far the bike is from the asphalt [m]. */
  private astray() { const n = this.auto.near, r = this.road, x = this.bike.pos[0] - r.x[n.i], y = this.bike.pos[1] - r.y[n.i]; return Math.hypot(x, y) - r.hw[n.i]; }
  private judge(h: number) {
    const b = this.bike, lean = b.lean, a = Math.abs(lean), f = b.front, r = b.rear;
    if (!Number.isFinite(b.pos[0])) { this.outcome = 'fell'; this.down = true; return; }
    if (!this.down) {
      this.maxLean = Math.max(this.maxLean, a);
      if (f.slideV > 1.6 && Math.abs(f.beta) > 0.16 && f.fz > 50) this.slipF += h; else this.slipF = Math.max(0, this.slipF - h * 0.5);
      if (r.slideV > 1.8 && Math.abs(r.beta) > 0.16 && r.fz > 50) { this.slipR += h; this.slideSide = Math.sign(lean); } else this.slipR = Math.max(0, this.slipR - h * 0.4);
      if (b.scrape > 700 && b.scrapeKind !== 'peg') this.fired += h; else this.fired = Math.max(0, this.fired - h * 0.2);
      const off = Math.abs(this.auto.near.dist) > 0 ? !(f.onRoad || r.onRoad) : false; if (off) this.offT += h; else this.offAt = this.time; if (this.mode !== 'auto' && this.offT > 0.9 && this.leftAt < 0) this.leftAt = this.offAt;
      const thrown = this.slipR > 0.02 && this.slideSide && lean * this.slideSide < -0.35 && Math.abs(b.leanRate) > 2.5;
      const own = this.mode !== 'auto', B = this.barrier; this.blow += ((B?.shove ?? 0) - 3 * this.blow) * h; // brushing along a rail is fine, but it cannot carry a fast bike round a tight bend
      const struck = b.speed > 4 && a < (own ? 1.13 : 0.85) ? /* further over it is falling already, and what it touches is not to blame */ own && B && this.blow > TOUGH ? { what: B.by } : B?.hits.find((q) => (own ? q.into > TOUGH : q.force > 1500)) : undefined;
      if (a > 1.13 || b.R[8] < 0.3 || (thrown && !own) || struck) {
        this.down = true; b.riderOn = false; this.crashAt = this.time;
        const wetTxt = this.c.water > 0.1 ? ' on the wet surface' : '';
        if (struck) { this.outcome = 'ran off the road'; this.cause = `Hit a ${struck.what} at ${(b.speed * 3.6).toFixed(0)} km/h.`; }
        else if (thrown) { this.outcome = 'high-side'; this.cause = 'The rear slid, then gripped again and threw the bike upright.'; }
        else if (this.offT > 0.15) { this.outcome = 'ran off the road'; this.cause = `Left the asphalt at ${(b.speed * 3.6).toFixed(0)} km/h and lost it on the verge.`; }
        else if (this.fired > 0.04 && this.slipF < 0.15 && this.slipR < 0.15) { this.outcome = 'grounded a hard part and fell'; this.cause = 'A cylinder touched down and lifted the tyres off the road.'; }
        else if (this.slipF >= this.slipR && this.slipF > 0) { this.outcome = 'low-side: front tyre let go'; this.cause = `The front asked for more than the ${f.peak.toFixed(2)} g the road could give${wetTxt}.`; }
        else if (this.slipR > 0) { this.outcome = 'low-side: rear tyre let go'; this.cause = `The rear asked for more than the ${r.peak.toFixed(2)} g the road could give${wetTxt}.`; }
        else { this.outcome = 'fell'; this.cause = 'The bike leaned past the point where the tyres could hold it.'; }
      } else if (own ? off && this.astray() > ASTRAY : this.offT > 0.9 && this.outcome === 'riding') { this.outcome = 'ran off the road'; this.cause = own ? 'Left the road and did not come back.' : `Ran out of road at ${(b.speed * 3.6).toFixed(0)} km/h: the corner needed more lean than the bike had.`; }
      else if (!own && b.speed < 1.6 && this.time > 1) { this.outcome = this.outcome === 'riding' ? 'stopped' : this.outcome; this.down = false; b.u.fill(0); }
      if (!this.reachedEnd && this.auto.near.i > this.finishIndex && this.outcome === 'riding') { this.reachedEnd = true; this.outcome = 'made it'; this.cause = ''; }
    }
    this.prevLean = lean;
  }
  /** After a fall: note when the rider, the bike and every loose part near them have lain still for a moment. Never sooner than a fall takes to watch, and never long after the bike and the rider lie still, even if a loose part keeps rolling downhill. */
  private settle(h: number) {
    const b = this.bike, since = this.time - this.crashAt, down = b.speed < 0.15 && Math.hypot(b.u[3], b.u[4], b.u[5]) < 0.3 && this.doll!.still > 0; this.lying = down ? this.lying + h : 0; this.calm = down && this.wreck!.calm([b.pos, this.doll!.x]) ? this.calm + h : 0;
    if (this.settledAt < 0 && (((this.calm > 1.2 || this.lying > 3) && since > 4.5) || since > 20)) this.settledAt = this.time;
  }
  get finished() { return this.reachedEnd || this.down || this.outcome === 'stopped' || this.outcome === 'ran off the road'; }

  private record() {
    const b = this.bike, n = this.auto.near, cy = Math.cos(b.yaw), sy = Math.sin(b.yaw);
    const pose = new Float32Array(16); pose.set([b.pos[0], b.pos[1], b.pos[2], b.quat[0], b.quat[1], b.quat[2], b.quat[3], b.q[6], b.q[7], b.q[8], b.q[9], b.q[10], b.q[11], b.q[12], b.hang, this.down ? 1 : 0]);
    const rubs: Rub[] = [], loose = this.c.surface === 'gravel', T = b.touch;
    for (let k = 0; k < b.p.hard.length; k++) { const j = k * 8; if (T[j] < 30) continue; const h = b.p.hard[k], x = b.point(h.link, h.p); rubs.push({ k, x: x[0], y: x[1], z: x[2], vx: T[j + 2], vy: T[j + 3], gx: T[j + 5], gy: T[j + 6], force: T[j], soft: loose || !T[j + 7], metal: h.kind !== 'body', up: 0 }); }
    [b.front, b.rear].forEach((w, k) => { if (w.slideV > 2 && w.fz > 120) rubs.push({ k: RUB.tyre + k, x: w.contact[0], y: w.contact[1], z: w.contact[2], vx: b.u[0], vy: b.u[1], gx: -w.normal[0] / w.normal[2], gy: -w.normal[1] / w.normal[2], force: w.fz * Math.min(1, w.slideV / 8), soft: loose || !w.onRoad, metal: false, up: 0 }); });
    this.barrier?.hits.slice(0, 6).forEach((w, k) => rubs.push({ k: RUB.wall + k, x: w.x, y: w.y, z: w.z, vx: w.vx, vy: w.vy, gx: 0, gy: 0, force: w.force, soft: w.what === 'tree', metal: w.what === 'guardrail', up: w.up }));
    if (this.doll) this.doll.rubs(rubs, (x, y) => loose || !this.surface.onRoad(x, y)); this.wreck?.rubs(rubs);
    this.samples.push({ t: this.time, s: (n.i + n.t) * this.road.ds, d: n.d, v: b.speed, lean: b.lean, tq: this.controls.steer, steer: b.q[D.steer], useF: b.front.use, useR: b.rear.use, fzF: b.front.fz, fzR: b.rear.fz, ax: b.accel[0] * cy + b.accel[1] * sy, ay: -b.accel[0] * sy + b.accel[1] * cy, peak: Math.min(b.front.peak, b.rear.peak), thr: this.controls.throttle, brk: this.controls.brakeF, scr: b.scrape, gear: b.gear, rpm: b.rpm, pose, body: this.doll ? Float32Array.from(this.doll.x) : null, bits: this.wreck?.lost ? this.wreck.state() : null, rubs: rubs.length ? rubs : NONE });
  }
}
