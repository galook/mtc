import { movingAverage, type RoadPath } from '../world/road';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** Where the tyres go when nothing else matters, as a share of the way from the middle of the road to its edge, and at most this far from the middle [m]: the track of the cars' left wheels, clear of the oil in the middle of the lane. */
const USUAL = 0.47, FAR = 1.75;
/** Metres the tyres keep from the edge of the asphalt, where the dirt lies, and how much more round a hairpin, where a bike easily runs wide. */
const EDGE = 0.85, SPARE = 0.3;
/** Metres the tyres keep from the middle of the road, and how much more in a bend towards it, because a leaning rider's head and shoulders are further over than the tyres. */
const MIDDLE = 0.7, HEAD = 0.5;
/** The widest a lane gets, however wide the asphalt is, and how much of a one-way road is used either side of its middle [m]. */
const LANE = 2.6, ONEWAY = 1.5;
/** The tightest circle the rider wants to turn the bike on [m], and the same on a slippery road. Only where the lane is tighter than that do they swing out over the middle. */
const TIGHTEST = 5.6, TIGHTEST_WET = 6.8;
/** How much more the way out of a bend counts than the way in: the rider turns in late, sees round the bend first, and opens the throttle on the straighter half. */
const LATE = 0.45;
/** How much a shorter way counts against a rounder one, 1 for no difference in a long steady bend. Without it the rider would go round every hairpin along its outside, only because that circle is the bigger one. */
const SHORT = 1.3;
/** Seconds: how lazily the rider drifts back to the usual place in the lane, and how gently they roll into a bend. Quicker than this and the bike has to be flicked over where a steep hairpin follows a bend the other way. */
const DRIFT = 1.15, ROLL = 1.2;
/** How much more the rider minds where they are when a bend is coming: they set the bike up wide for it. */
const KEEN = 12;
/** How far through a bend, 0 at its start and 1 at its end, the rider begins to leave the middle of the lane for the inside, and where they may be all the way over: they wait until they see where the road goes. */
const COME_IN = 0.2, ALL_IN = 0.8;

/** What the rider may use at each place along the road and where they would like to be, in metres to the left of its middle. */
interface Room { best: Float64Array; /** How much they mind not being there, 1 on an open road */ keen: Float64Array; lo: Float64Array; hi: Float64Array; /** As far as the tyres may go whatever happens */ edge: Float64Array; /** How much of the turning nearby is already behind, 0 before a bend and 1 after it */ past: Float64Array }
export function roomOn(road: RoadPath, traffic: string): Room {
  const n = road.n, ds = road.ds, at = (m: number) => Math.round(m / ds), f = () => new Float64Array(n), best = f(), keen = f(), lo = f(), hi = f(), edge = f(), past = f(), side = traffic === 'right' ? -1 : 1;
  // how wide the road is, how much it bends here, and how much on average over the stretch about to be ridden
  const w = movingAverage(road.hw, at(12)), bend = movingAverage(movingAverage(road.k, at(6)), at(6)), here = movingAverage(bend, at(4)), sum = f(), all = f(); for (let i = 1; i < n; i++) { sum[i] = sum[i - 1] + road.k[i]; all[i] = all[i - 1] + Math.abs(road.k[i]); }
  for (let i = 0; i < n; i++) {
    edge[i] = Math.max(0, Math.min(w[i], road.hw[i]) - EDGE); const a = Math.min(n - 1, i + at(4)), b = Math.min(n - 1, i + at(34)), soon = b > a ? (sum[b] - sum[a]) / (b - a) : 0, ahead = all[Math.min(n - 1, i + at(22))] - all[i], behind = all[i] - all[Math.max(0, i - at(22))]; past[i] = (behind + 0.075 / ds) / (behind + ahead + 0.15 / ds);
    if (road.oneway) { hi[i] = Math.min(ONEWAY, edge[i]); lo[i] = -hi[i]; }
    else {
      // On a narrow road there is no lane to be in the middle of: the rider keeps over to the side, less so the narrower it gets. There must be no step between the two, or the bike swerves wherever the width wavers.
      const usual = clamp(Math.min(USUAL * w[i], w[i] - 1.15), 0, FAR), out = Math.max(usual, Math.min(LANE, edge[i] - SPARE * clamp(Math.abs(bend[i]) * 8, 0, 1))), into = clamp(-side * bend[i] * 40, 0, 1), near = Math.min(MIDDLE + HEAD * into, usual - 0.4 + 0.25 * into);
      best[i] = side * usual; lo[i] = Math.min(side * near, side * out); hi[i] = Math.max(side * near, side * out);
    }
    const wait = clamp((ALL_IN - past[i]) / (ALL_IN - COME_IN), 0, 1) * clamp(Math.abs(bend[i]) * 150 - 0.5, 0, 1); if (bend[i] > 0) hi[i] -= wait * (hi[i] - best[i]); else lo[i] += wait * (best[i] - lo[i]);
    // over to the outside while the bend is still to come, to the inside once most of it is behind
    const set = clamp((here[i] - soon) * 40, -1, 1); best[i] += set * (set > 0 ? hi[i] - best[i] : best[i] - lo[i]); keen[i] = 1 + KEEN * clamp(-Math.sign(soon) * set, 0, 1);
  }
  return { best, keen, lo, hi, edge, past };
}

/**
 * The way a rider takes through their lane, in metres to the left of the middle of the road: the one that bends least, and least suddenly, within the room there is.
 * That makes it wide before a bend, close to the inside in it and wide after it, runs quick left-right bends together, and takes no notice of small kinks in the road.
 *
 * It is found step by step: measure how the way so far bends and how moving each metre of it sideways would change that, solve for the best move, and measure again.
 */
export function wayThrough(road: RoadPath, traffic: string, slippery = false): Float64Array {
  const least = slippery ? TIGHTEST_WET : TIGHTEST, n = road.n, ds = road.ds, { best, keen, lo, hi, edge, past } = roomOn(road, traffic), f = (m = n) => new Float64Array(m), nx = Float64Array.from(road.hdg, (h) => -Math.sin(h)), ny = Float64Array.from(road.hdg, Math.cos);
  const sharp = movingAverage(road.k.map(Math.abs), Math.round(12 / ds)), pace = sharp.map((k) => clamp(Math.sqrt(5 / Math.max(1e-4, k)), 5, 20)) /* roughly the speed [m/s] */, less = past.map((p) => 1 + LATE * (2 * p - 1));
  // where the lane is too tight, the rider lets the bike run over the middle in one round sweep instead of fighting for the lane
  const tight = Float64Array.from({ length: n }, (_, i) => clamp((Math.abs(road.k[i] / Math.max(0.2, 1 - road.k[i] * best[i])) * least - 0.95) * 4, 0, 1)), wide = Math.round(12 / ds), firm = movingAverage(tight.map((_, i) => Math.max(...tight.subarray(Math.max(0, i - wide), i + wide + 1))), Math.round(5 / ds)).map((t) => 2 * 0.002 ** t);
  const o = best.slice(), px = f(), py = f(), k = f(), h = f(), J = f(3 * n), base = f(4 * n), pull = f(), A = f(4 * n), b = f(), held = new Int8Array(3 * n), ONE = [1], row = (i: number) => [J[3 * i], J[3 * i + 1], J[3 * i + 2]];
  /** Curvature at i when the points before, at and after it are moved sideways by a, m and c. */
  const bent = (i: number, a: number, m: number, c: number) => { const mx = px[i] + nx[i] * m, my = py[i] + ny[i] * m, ux = mx - px[i - 1] - nx[i - 1] * a, uy = my - py[i - 1] - ny[i - 1] * a, vx = px[i + 1] + nx[i + 1] * c - mx, vy = py[i + 1] + ny[i + 1] * c - my; return (2 * Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) / Math.max(0.1, Math.hypot(ux, uy) + Math.hypot(vx, vy)); };
  /** Adds weight * (row . move + was)^2 to what is to be made small, the row starting at sample j. */
  const add = (M: Float64Array, r: Float64Array, j: number, row: number[], was: number, weight: number) => { for (let p = 0; p < row.length; p++) { r[j + p] -= weight * row[p] * was; for (let q = 0; q <= p; q++) M[4 * (j + p) + p - q] += weight * row[p] * row[q]; } };
  for (let round = 0; round < 25; round++) {
    const e = 1e-4, press = Math.min(1, 0.001 * 3 ** round); // the limits start soft and harden, or the search jumps between them for ever
    for (let i = 0; i < n; i++) { px[i] = road.x[i] + nx[i] * o[i]; py[i] = road.y[i] + ny[i] * o[i]; } base.fill(0); pull.fill(0);
    for (let i = 0; i < n; i++) h[i] = i < n - 1 ? Math.max(0.1, Math.hypot(px[i + 1] - px[i], py[i + 1] - py[i])) : ds;
    for (let i = 1; i < n - 1; i++) { k[i] = bent(i, 0, 0, 0); J[3 * i] = (bent(i, e, 0, 0) - bent(i, -e, 0, 0)) / (2 * e); J[3 * i + 1] = (bent(i, 0, e, 0) - bent(i, 0, -e, 0)) / (2 * e); J[3 * i + 2] = (bent(i, 0, 0, e) - bent(i, 0, 0, -e)) / (2 * e); }
    for (let i = 0; i < n; i++) {
      if (i && i < n - 1) add(base, pull, i - 1, row(i), k[i], h[i] * less[i]);
      if (i && i < n - 2) { const g = (ROLL * pace[i]) / h[i]; add(base, pull, i - 1, [-J[3 * i], J[3 * i + 3] - J[3 * i + 1], J[3 * i + 4] - J[3 * i + 2], J[3 * i + 5]], k[i + 1] - k[i], h[i] * g * g); }
      add(base, pull, i, ONE, o[i] - best[i], (ds * keen[i]) / (DRIFT * pace[i]) ** 4); base[4 * i] += 1e-6;
      const m = SHORT * sharp[i] ** 2; pull[i] += (m * k[i] * h[i]) / 2; if (i < n - 1) add(base, pull, i, [-1, 1], 0, m / (2 * h[i]));
    }
    // Which limits hold the rider back is found by trying: solve, see which are broken and which no longer matter, solve again.
    for (let turn = 0; turn < 12; turn++) {
      A.set(base); b.set(pull);
      for (let i = 0; i < n; i++) { const lane = held[3 * i], out = held[3 * i + 1], bend = held[3 * i + 2]; if (lane) add(A, b, i, ONE, o[i] - (lane > 0 ? hi[i] : lo[i]), firm[i] * press); if (out) add(A, b, i, ONE, o[i] - out * edge[i], 50 * press); if (bend) add(A, b, i - 1, row(i), k[i] - bend / least, 2e4 * press); }
      // Cholesky: A is symmetric and reaches only 3 samples either side
      for (let i = 0; i < n; i++) for (let j = Math.max(0, i - 3); j <= i; j++) { let s = A[4 * i + i - j]; for (let q = Math.max(0, i - 3); q < j; q++) s -= A[4 * i + i - q] * A[4 * j + j - q]; A[4 * i + i - j] = i === j ? Math.sqrt(Math.max(1e-12, s)) : s / A[4 * j]; }
      for (let i = 0; i < n; i++) { for (let j = Math.max(0, i - 3); j < i; j++) b[i] -= A[4 * i + i - j] * b[j]; b[i] /= A[4 * i]; }
      for (let i = n - 1; i >= 0; i--) { for (let j = i + 1; j <= Math.min(n - 1, i + 3); j++) b[i] -= A[4 * j + j - i] * b[j]; b[i] /= A[4 * i]; }
      let other = 0; for (let i = 0; i < n; i++) { const at = o[i] + b[i], q = i && i < n - 1 ? k[i] + J[3 * i] * b[i - 1] + J[3 * i + 1] * b[i] + J[3 * i + 2] * b[i + 1] : 0, now = [at > hi[i] ? 1 : at < lo[i] ? -1 : 0, Math.abs(at) > edge[i] ? Math.sign(at) : 0, Math.abs(q) > 1 / least ? Math.sign(q) : 0]; for (let c = 0; c < 3; c++) if (held[3 * i + c] !== now[c]) { held[3 * i + c] = now[c]; other++; } }
      if (!other) break;
    }
    let most = 0; for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(b[i])); const step = Math.min(round < 12 ? 1 : 0.5, 1 / most); for (let i = 0; i < n; i++) o[i] += step * b[i];
    if (press === 1 && most < 0.005) break;
  }
  return o.map((v, i) => clamp(v, -edge[i], edge[i]));
}
