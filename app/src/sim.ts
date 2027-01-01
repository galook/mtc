import { Autopilot, planLine, type Line } from './physics/autopilot';
import { Bike, D, type Controls } from './physics/bike';
import type { Conditions } from './physics/conditions';
import { fullLean } from './physics/rider';
import { leanOf, Steady } from './physics/steady';
import { r1200gs, type BikeParams } from './physics/params';
import { Ragdoll, ridingJoints } from './ride/body';
import type { Ridden } from './ride/ride';
import { Barrier, type Solids } from './ride/solids';
import { RUB, Wreck, type Rub } from './ride/wreck';
import { findCorner, nearest, type RoadPath } from './world/road';
import { RoadSurface, type HeightFn } from './world/surface';

export type Mode = 'auto' | 'assist' | 'raw';
/** How much is ridden: from a little before the chosen bend to just after it, or all of the road that is built. */
export type Extent = 'bend' | 'road';
export type Outcome = 'riding' | 'made it' | 'low-side: front tyre let go' | 'low-side: rear tyre let go' | 'high-side' | 'grounded a hard part and fell' | 'ran off the road' | 'stopped' | 'fell';
export interface PlayerInput { steer: number; throttle: number; brake: number; rear: number; hang: number }
export interface Sample { t: number; s: number; d: number; v: number; lean: number; tq: number; steer: number; useF: number; useR: number; fzF: number; fzR: number; ax: number; ay: number; peak: number; thr: number; brk: number; scr: number; gear: number; rpm: number; pose: Float32Array; body: Float32Array | null; /** Loose parts, see PN in ride/wreck.ts */ bits: Float32Array | null; /** Everything rubbing on the ground */ rubs: Rub[] }
const NONE: Rub[] = [];
/** Assisted riding: speed across the road at a full push [m/s], how eagerly the bike goes to the place the player has chosen [1/s], how quickly it may move there and never less than `LEAST` [m/s2], how far from the edge of the asphalt it stops [m], the share of the grip that bend and swerve may use together, the tightest bend it cuts into [m], how far ahead it looks [s], and how long a lean takes to build up [s]. */
const ACROSS = 3.2, EAGER = 2, QUICK = 6, LEAST = 0.8, EDGE = 1.1, SPARE = 0.58, TIGHTEST = 8, SEE = 0.5, LATE = 0.22;
/** How fast the assisted rider's brakes come off once the key is let go [m/s3]. */
const LET_GO = 16;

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
  private acc = 0; private recAt = 0; private slipF = 0; private slipR = 0; private fired = 0; private prevLean = 0; private gustT = 0; private offT = 0; private reachedEnd = false; private slideSide = 0; private pull = 0; private steady = new Steady(); private move = { to: 0, at: 0, rate: 0, push: 0 };
  constructor(public road: RoadPath, ground: HeightFn, public c: Conditions, public cornerAt: number) {
    this.corner = findCorner(road, cornerAt, 12); this.surface = new RoadSurface(road, ground, c); this.reset();
  }
  reset() {
    const c = this.c; this.surface.refresh();
    this.bike = new Bike(applyConditions(c), this.surface); const b = this.bike; b.abs = c.abs; b.tc = c.tc; this.barrier = this.solids ? new Barrier(this.solids) : null; b.outside = this.mode === 'auto' ? this.barrier?.push ?? null : (q) => { this.barrier?.push(q); if (q.riderOn) this.steady.push(q); };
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
    this.outcome = 'riding'; this.cause = ''; this.down = false; this.doll = this.wreck = null; this.time = 0; this.samples = []; this.acc = this.recAt = this.slipF = this.slipR = this.fired = this.offT = 0; this.crashAt = this.settledAt = -1; this.calm = this.lying = 0; this.maxLean = 0; this.minGrip = 1; this.reachedEnd = false; this.apexSpeed = l.v[this.corner.apex]; this.prevLean = 0; this.slideSide = this.pull = this.gustT = 0; this.steady.reset(); this.move = { to: 0, at: 0, rate: 0, push: 0 };
    this.controls = { steer: 0, throttle: 0, brakeF: 0, brakeR: 0, hang: 0 };
  }
  /** Ground height for things that have come off. Looks near the last answer first, and everywhere once that is off the road. */
  private footing() { const at = { i: 0, t: 0, d: 0, dist: 0 }, r = this.road; let hint = this.auto.near.i; return (x: number, y: number) => { let n = nearest(r, x, y, hint, at); if (n.dist > r.hw[n.i]) n = nearest(r, x, y, -1, at); hint = n.i; return this.surface.height(x, y, hint); }; }
  /** Takes over a ride that was worked out elsewhere, as if it had been ridden here. */
  adopt(r: Ridden) {
    this.mode = 'auto'; this.extent = r.extent; this.samples = r.samples; this.outcome = r.outcome; this.cause = r.cause; this.down = r.down; this.time = r.time; this.crashAt = r.crashAt; this.settledAt = r.settledAt; this.maxLean = r.maxLean; this.apexSpeed = r.apexSpeed;
    this.startIndex = r.startIndex; this.finishIndex = r.finishIndex; this.tail = r.tail; this.line = r.line; this.reachedEnd = r.outcome === 'made it'; this.doll = null; this.wreck = r.wreck && Object.assign(Object.create(Wreck.prototype) as Wreck, r.wreck);
  }
  /** How fast the brakes come off once released [m/s3]; the braking cues allow for it */ get letGo() { return this.mode === 'raw' ? 60 : LET_GO; }
  get station() { return (this.auto.near.i + this.auto.near.t) * this.road.ds; }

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
      const A = this.auto, S = this.steady, target = A.steerTarget(b, h); // also keeps the position on the road up to date
      const v = b.speed; let left = 1, to: number;
      if (this.mode === 'assist') {
        // The help: the bike follows the road, the keys move it across, and brake and throttle only get the grip that cornering leaves over.
        const lat = (v * Math.abs(b.u[5])) / (0.9 * A.line.mu * 9.81); left = Math.sqrt(Math.max(0.04, 1 - lat * lat)); to = this.follow(h, -I.steer * Math.min(ACROSS, v * 0.35));
      } else to = Math.sign(I.steer) * fullLean(Math.max(1, v - 8 * out.brakeF - 3 * out.brakeR), A.line.mu, c.maxLean, Math.abs(I.steer)); // the player says how far to lean, also further than the tyres hold. Under braking the bike will soon be slower and can hold less
      // the bike goes straight where the keys send it, until a tyre slides. Then the computer's rider has the bars, and has to catch it or fall
      const firm = S.update(b, to, Math.min(1, 0.15 + (0.85 * A.line.mu) / 1.1), h); if (S.hold >= 1) { A.lean.reset(S.lean); out.steer = firm; } else out.steer = S.hold * firm + (1 - S.hold) * A.lean.update(b, this.mode === 'assist' ? target : to, h);
      if (this.mode === 'assist') { // the keys ask for a push or a pull, and the rider's hand and foot give it smoothly
        const ask = I.brake || I.rear ? -Math.max(I.brake * 11, I.rear * 6) * left : I.throttle ? I.throttle * 4 * left * Math.min(1, 0.3 + v / 14) : -0.5; this.pull += Math.max(-20 * h, Math.min(LET_GO * h, ask - this.pull)); const q = A.speedControls(b, h, v, this.pull); out.throttle = q.throttle; out.brakeF = q.brakeF; out.brakeR = q.brakeR;
      } else { out.throttle += (I.throttle - out.throttle) * Math.min(1, h * 9); out.brakeF += (I.brake - out.brakeF) * Math.min(1, h * 10); out.brakeR += (Math.max(I.rear, I.brake * 0.1) - out.brakeR) * Math.min(1, h * 10); }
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
   * Assisted: the lean that keeps the bike on the road, and moves it across. The keys move the place to ride at, by `want` [m/s] to the left, and the bike goes there in one sweep: taps add up to a place instead of each
   * pushing the bike over and catching it again. It stays short of the edges, and off the inside of a bend that would then be too tight for this speed.
   * It steers for a place ahead, as people do. Following the line under the wheels would copy every kink of the map's road into the lean.
   */
  private follow(h: number, want: number) {
    const A = this.auto, L = A.line, m = this.move, b = this.bike, v = Math.max(2, b.speed), at = A.near.i, grip = SPARE * L.mu * 9.81, bend = at + v * 1.5, soon = at + v * 0.5, slow = Math.min(1, v / 14); let lo = -99, hi = 99, kl = 0, kr = 0;
    for (let i = at, end = Math.min(L.n - 1, at + Math.round(2 + v * 2.5)); i <= end; i++) {
      const k = L.k[i], o = L.off[i], w = Math.max(0, this.road.hw[i] - EDGE), a = (1.05 * L.v[i]) ** 2; lo = Math.max(lo, -w - o); hi = Math.min(hi, w - o); if (i <= soon) { kl = Math.max(kl, k); kr = Math.max(kr, -k); }
      if (i <= bend && Math.abs(k) > 1e-3) { const R = 1 / Math.abs(k), inside = Math.max(0, Math.min(R - a / grip, R - TIGHTEST)); if (k > 0) hi = Math.min(hi, inside); else lo = Math.max(lo, -inside); }
    }
    lo = Math.min(0, lo); hi = Math.max(0, hi); // the planned line is always allowed
    // moving across takes lean of its own, and in a bend only as much as the bend leaves over
    const toL = slow * Math.max(LEAST, Math.min(QUICK, grip - v * v * kl)), toR = slow * Math.max(LEAST, Math.min(QUICK, grip - v * v * kr));
    // the place is never further off than a full push needs, so letting go soon stops the bike, and a key for the other side turns it round at once
    const far = ACROSS / EAGER; if (want * (m.to - m.at) < 0) m.to += (m.at - m.to) * Math.min(1, 15 * h); m.to = Math.max(lo, Math.min(hi, Math.max(m.at - far, Math.min(m.at + far, m.to + want * h))));
    // slower the closer it gets to where it must stop, and back again when that place has moved
    const near = (room: number, stop: number) => (room > 0 ? Math.min(Math.sqrt(1.2 * stop * room), 4 * room) : 1.3 * room), rate = Math.max(-ACROSS, Math.min(ACROSS, Math.max(-near(m.at - lo, toL), Math.min(near(hi - m.at, toR), EAGER * (m.to - m.at)))));
    m.push = Math.max(-toR, Math.min(toL, (rate - m.rate) * 4 * EAGER)); m.rate += m.push * h; m.at += m.rate * h; A.shift = m.at; A.shiftRate = m.rate; A.shiftPush = m.push;
    // a lean takes a moment to build up, so this steers from where the bike will be by then
    const w = b.u[5] * LATE, h0 = Math.atan2(b.u[1], b.u[0]), hd = h0 + w, on = b.speed * LATE, see = 2.5 + v * SEE, s = Math.min(L.n - 1.001, at + A.near.t + (see + on) / this.road.ds), j = Math.floor(s), f = s - j, q = m.at + (m.rate * (see + on)) / v, dir = L.hdg[j];
    const x = L.x[j] + (L.x[j + 1] - L.x[j]) * f - Math.sin(dir) * q - b.pos[0] - on * Math.cos(h0 + w / 2), y = L.y[j] + (L.y[j + 1] - L.y[j]) * f + Math.cos(dir) * q - b.pos[1] - on * Math.sin(h0 + w / 2);
    // as much as the bend needs, also when that is more than the tyres have: too fast is too fast
    const cap = Math.max(0.8 * L.mu * 9.81, v * v * Math.max(kl, kr)), a = (2 * v * v * (y * Math.cos(hd) - x * Math.sin(hd))) / Math.max(4, x * x + y * y) + m.push; return Math.max(-1.05, Math.min(1.05, leanOf(Math.max(-cap, Math.min(cap, a)))));
  }

  private judge(h: number) {
    const b = this.bike, lean = b.lean, a = Math.abs(lean), f = b.front, r = b.rear;
    if (!Number.isFinite(b.pos[0])) { this.outcome = 'fell'; this.down = true; return; }
    if (!this.down) {
      this.maxLean = Math.max(this.maxLean, a);
      if (f.slideV > 1.6 && Math.abs(f.beta) > 0.16 && f.fz > 50) this.slipF += h; else this.slipF = Math.max(0, this.slipF - h * 0.5);
      if (r.slideV > 1.8 && Math.abs(r.beta) > 0.16 && r.fz > 50) { this.slipR += h; this.slideSide = Math.sign(lean); } else this.slipR = Math.max(0, this.slipR - h * 0.4);
      if (b.scrape > 700 && b.scrapeKind !== 'peg') this.fired += h; else this.fired = Math.max(0, this.fired - h * 0.2);
      const off = Math.abs(this.auto.near.dist) > 0 ? !(f.onRoad || r.onRoad) : false; if (off) this.offT += h;
      const thrown = this.slipR > 0.02 && this.slideSide && lean * this.slideSide < -0.35 && Math.abs(b.leanRate) > 2.5;
      const struck = b.speed > 4 && a < 0.85 ? /* further over it is falling already, and what it touches is not to blame */ this.barrier?.hits.find((q) => q.force > 1500) : undefined;
      if (a > 1.13 || b.R[8] < 0.3 || thrown || struck) {
        this.down = true; b.riderOn = false; this.crashAt = this.time;
        const wetTxt = this.c.water > 0.1 ? ' on the wet surface' : '';
        if (struck) { this.outcome = 'ran off the road'; this.cause = `Hit a ${struck.what} at ${(b.speed * 3.6).toFixed(0)} km/h.`; }
        else if (thrown) { this.outcome = 'high-side'; this.cause = 'The rear slid, then gripped again and threw the bike upright.'; }
        else if (this.offT > 0.15) { this.outcome = 'ran off the road'; this.cause = `Left the asphalt at ${(b.speed * 3.6).toFixed(0)} km/h and lost it on the verge.`; }
        else if (this.fired > 0.04 && this.slipF < 0.15 && this.slipR < 0.15) { this.outcome = 'grounded a hard part and fell'; this.cause = 'A cylinder touched down and lifted the tyres off the road.'; }
        else if (this.slipF >= this.slipR && this.slipF > 0) { this.outcome = 'low-side: front tyre let go'; this.cause = `The front asked for more than the ${f.peak.toFixed(2)} g the road could give${wetTxt}.`; }
        else if (this.slipR > 0) { this.outcome = 'low-side: rear tyre let go'; this.cause = `The rear asked for more than the ${r.peak.toFixed(2)} g the road could give${wetTxt}.`; }
        else { this.outcome = 'fell'; this.cause = 'The bike leaned past the point where the tyres could hold it.'; }
      } else if (this.offT > 0.9 && this.outcome === 'riding') { this.outcome = 'ran off the road'; this.cause = `Ran out of road at ${(b.speed * 3.6).toFixed(0)} km/h: the corner needed more lean than the bike had.`; }
      else if (b.speed < 1.6 && this.time > 1) { this.outcome = this.outcome === 'riding' ? 'stopped' : this.outcome; this.down = false; b.u.fill(0); }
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
