/** Road centreline sampled at a fixed step, shared by the physics and the renderer. Local metres: x east, y north, z up. */
export interface RoadPath {
  /** 0..1: how far the road runs over a bridge, where the survey shows the ground below and not the road */ span?: Float64Array;
  n: number; ds: number; /** All lanes run the same way, as on a roundabout */ oneway?: boolean;
  x: Float64Array; y: Float64Array; z: Float64Array;
  hdg: Float64Array;       // unwrapped heading [rad]
  k: Float64Array;         // curvature, positive to the left [1/m]
  bank: Float64Array;      // cross slope: height gained per metre to the left
  half: number;            // typical half of the paved width [m]
  hw: Float64Array;        // half width at each sample [m]
  centre?: boolean; edge?: boolean; // painted centre dashes and edge lines
}

/** Smooth y to minimise sum w (y - y0)^2 + lam * (second or third difference)^2, by conjugate gradients. */
export function smooth(y0: ArrayLike<number>, lam: number, order: 2 | 3 = 3, w?: ArrayLike<number>): Float64Array {
  const n = y0.length, c = order === 2 ? [1, -2, 1] : [-1, 3, -3, 1], m = c.length;
  const W = w ?? new Float64Array(n).fill(1);
  const mul = (v: Float64Array) => {
    const o = new Float64Array(n);
    for (let i = 0; i < n; i++) o[i] = W[i] * v[i];
    for (let i = 0; i + m <= n; i++) { let d = 0; for (let j = 0; j < m; j++) d += c[j] * v[i + j]; d *= lam; for (let j = 0; j < m; j++) o[i + j] += c[j] * d; }
    return o;
  };
  const x = Float64Array.from(y0), r = new Float64Array(n), Ax = mul(x); let rr = 0;
  for (let i = 0; i < n; i++) { r[i] = W[i] * y0[i] - Ax[i]; rr += r[i] * r[i]; }
  const p = r.slice(), tol = 1e-10 * n;
  for (let it = 0; it < 4000 && rr > tol; it++) {
    const Ap = mul(p); let pAp = 0; for (let i = 0; i < n; i++) pAp += p[i] * Ap[i];
    const a = rr / pAp; let r2 = 0; for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; r2 += r[i] * r[i]; }
    const b = r2 / rr; rr = r2; for (let i = 0; i < n; i++) p[i] = r[i] + b * p[i];
  }
  return x;
}

export function movingAverage(a: ArrayLike<number>, r: number): Float64Array {
  const n = a.length, o = new Float64Array(n); let s = 0, c = 0;
  for (let i = -r; i < n; i++) { if (i + r < n) { s += a[i + r]; c++; } if (i - r - 1 >= 0) { s -= a[i - r - 1]; c--; } if (i >= 0) o[i] = s / c; }
  return o;
}

/** Resample a polyline at a fixed step. */
export function resample(px: ArrayLike<number>, py: ArrayLike<number>, step: number): { x: Float64Array; y: Float64Array } {
  const s = [0]; for (let i = 1; i < px.length; i++) s.push(s[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1]));
  const L = s[s.length - 1], n = Math.max(4, Math.round(L / step) + 1), x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) { const t = (L * i) / (n - 1); while (j < s.length - 2 && s[j + 1] < t) j++; const f = (t - s[j]) / Math.max(1e-9, s[j + 1] - s[j]); x[i] = px[j] + (px[j + 1] - px[j]) * f; y[i] = py[j] + (py[j + 1] - py[j]) * f; }
  return { x, y };
}

export function headingsAndCurvature(x: Float64Array, y: Float64Array): { hdg: Float64Array; k: Float64Array } {
  const n = x.length, hdg = new Float64Array(n), k = new Float64Array(n);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); hdg[i] = Math.atan2(y[b] - y[a], x[b] - x[a]); if (i) { while (hdg[i] - hdg[i - 1] > Math.PI) hdg[i] -= 2 * Math.PI; while (hdg[i] - hdg[i - 1] < -Math.PI) hdg[i] += 2 * Math.PI; } }
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); k[i] = (hdg[b] - hdg[a]) / Math.max(1e-6, Math.hypot(x[b] - x[a], y[b] - y[a])); }
  return { hdg, k };
}

/** Shortest way from one place and heading to another that never turns tighter than radius r, as points a metre apart. */
export function tightest(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number, r: number, step = 1): { pts: [number, number][]; len: number; turn: number } | null {
  const T = 2 * Math.PI, mod = (a: number) => ((a % T) + T) % T, dx = (x1 - x0) / r, dy = (y1 - y0) / r, D = Math.hypot(dx, dy), th = Math.atan2(dy, dx), a = mod(h0 - th), b = mod(h1 - th), sa = Math.sin(a), sb = Math.sin(b), ca = Math.cos(a), cb = Math.cos(b), cab = Math.cos(a - b); let best: { w: [number, number, number]; m: string; L: number } | null = null;
  const take = (t: number, p: number, q: number, m: string) => { if (![t, p, q].every(Number.isFinite)) return; const L = t + p + q; if (!best || L < best.L) best = { w: [t, p, q], m, L }; };
  let u = 2 + D * D - 2 * cab + 2 * D * (sa - sb); if (u >= 0) { const g = Math.atan2(cb - ca, D + sa - sb); take(mod(-a + g), Math.sqrt(u), mod(b - g), 'LSL'); }
  u = 2 + D * D - 2 * cab + 2 * D * (sb - sa); if (u >= 0) { const g = Math.atan2(ca - cb, D - sa + sb); take(mod(a - g), Math.sqrt(u), mod(-mod(b) + g), 'RSR'); }
  u = -2 + D * D + 2 * cab + 2 * D * (sa + sb); if (u >= 0) { const p = Math.sqrt(u), g = Math.atan2(-ca - cb, D + sa + sb) - Math.atan2(-2, p); take(mod(-a + g), p, mod(-mod(b) + g), 'LSR'); }
  u = D * D - 2 + 2 * cab - 2 * D * (sa + sb); if (u >= 0) { const p = Math.sqrt(u), g = Math.atan2(ca + cb, D - sa - sb) - Math.atan2(2, p); take(mod(a - g), p, mod(b - g), 'RSL'); }
  u = (6 - D * D + 2 * cab + 2 * D * (sa - sb)) / 8; if (Math.abs(u) <= 1) { const p = mod(T - Math.acos(u)), t = mod(a - Math.atan2(ca - cb, D - sa + sb) + p / 2); take(t, p, mod(a - b - t + p), 'RLR'); }
  u = (6 - D * D + 2 * cab + 2 * D * (sb - sa)) / 8; if (Math.abs(u) <= 1) { const p = mod(T - Math.acos(u)), t = mod(-a + Math.atan2(-ca + cb, D + sa - sb) + p / 2); take(t, p, mod(mod(b) - a - t + p), 'LRL'); }
  if (!best) return null; const { w, m, L } = best as { w: [number, number, number]; m: string; L: number }, pts: [number, number][] = [], n = Math.max(2, Math.round((L * r) / step)); let turn = 0; for (let i = 0; i < 3; i++) if (m[i] !== 'S') turn += w[i];
  for (let i = 0; i <= n; i++) { let s = (L * i) / n, x = x0, y = y0, h = h0; for (let k = 0; k < 3 && s > 0; k++) { const d = Math.min(s, w[k]); if (m[k] === 'S') { x += Math.cos(h) * d * r; y += Math.sin(h) * d * r; } else { const g = m[k] === 'L' ? 1 : -1; x += g * r * (Math.sin(h + g * d) - Math.sin(h)); y -= g * r * (Math.cos(h + g * d) - Math.cos(h)); h += g * d; } s -= d; } pts.push([x, y]); }
  return { pts, len: L * r, turn };
}
/** Where a road is drawn tighter than any vehicle can turn, a street corner as a kink for example, put in the curve a vehicle would drive. */
export function ease(x: Float64Array, y: Float64Array, rmin: number, ds = 1): { x: Float64Array; y: Float64Array } {
  for (let g = 0; g < 8; g++) {
    const n = x.length, { hdg, k } = headingsAndCurvature(x, y), lim = 1 / (rmin * 0.94); let a = -1; for (let i = 4; i < n - 4 && a < 0; i++) if (Math.abs(k[i]) > lim) a = i; if (a < 0) break;
    let b = a; for (let i = a; i < Math.min(n - 4, b + 9 / ds); i++) if (Math.abs(k[i]) > lim) b = i; let done = false;
    for (let pass = 0; pass < 2 && !done; pass++) for (let d = 2; d < 40 && !done; d++) {
      const i = Math.max(1, a - d), j = Math.min(n - 2, b + d), p = tightest(x[i], y[i], hdg[i], x[j], y[j], hdg[j], rmin * 1.06, ds); if (!p) continue; const was = (j - i) * ds, bend = Math.abs(hdg[j] - hdg[i]); if (p.len > was + (pass ? 26 : 5) || p.turn > bend + (pass ? 3.4 : 1)) { if (i === 1 && j === n - 2) break; continue; }
      const nx = [...x.slice(0, i), ...p.pts.map((q) => q[0]), ...x.slice(j + 1)], ny = [...y.slice(0, i), ...p.pts.map((q) => q[1]), ...y.slice(j + 1)], r = resample(nx, ny, ds); x = r.x; y = r.y; done = true;
    }
    if (!done) break;
  }
  return { x: smooth(x, 5, 3), y: smooth(y, 5, 3) };
}

/**
 * Turn sparse map points into a rideable centreline. Map nodes are a metre or so off and
 * joined by straight lines, so fit the smoothest curve that stays close to them.
 */
export function buildPath(px: ArrayLike<number>, py: ArrayLike<number>, half: number, height: (x: number, y: number) => number, ds = 1, stiffness = 60, bridge?: (x: number, y: number) => boolean, rmin = 0, soft = 4000): RoadPath {
  let { x, y } = resample(px, py, ds);
  x = smooth(x, stiffness * 30); y = smooth(y, stiffness * 30);
  ({ x, y } = resample(x, y, ds)); if (rmin) ({ x, y } = ease(x, y, rmin, ds));
  const n = x.length, { hdg, k: k0 } = headingsAndCurvature(x, y), k = movingAverage(k0, 2), z0 = new Float64Array(n), over = new Float64Array(n);
  for (let i = 0; i < n; i++) z0[i] = height(x[i], y[i]);
  if (bridge) for (let i = 0; i < n; i++) if (bridge(x[i], y[i])) { let e = i; while (e < n - 1 && bridge(x[e + 1], y[e + 1])) e++; const a = Math.max(0, i - 5), b = Math.min(n - 1, e + 5), za = z0[a], zb = z0[b]; for (let j = a; j <= b; j++) { over[j] = 1; z0[j] = za + ((zb - za) * (j - a)) / Math.max(1, b - a); } i = e; }
  const flat = spanGaps(z0, ds), z = level(smooth(flat, soft, 2), ds); for (let i = 0; i < n; i++) if (Math.abs(flat[i] - z0[i]) > 0.25) for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) over[j] = 1; const span = movingAverage(over, 5);
  return { n, ds, x, y, z, hdg, k, span, bank: designBank(k), half, hw: new Float64Array(n).fill(half) };
}

/** Cross slope by usual rural-road design practice: 2.5% crown-free minimum, up to 7% in tight bends. */
export function designBank(k: Float64Array, max = 0.07): Float64Array {
  const raw = new Float64Array(k.length); for (let i = 0; i < k.length; i++) raw[i] = -Math.sign(k[i]) * Math.min(max, 0.02 + Math.abs(k[i]) * 1.6) * Math.min(1, Math.abs(k[i]) * 250);
  return movingAverage(movingAverage(raw, 10), 6);
}

export interface Nearest { i: number; t: number; d: number; dist: number }
/** Closest point on the path. `hint` limits the search to a window; -1 searches everything. */
export function nearest(p: { x: Float64Array; y: Float64Array; n: number }, x: number, y: number, hint: number, out: Nearest, win = 12): Nearest {
  let a = 0, b = p.n - 1; if (hint >= 0) { a = Math.max(0, hint - win); b = Math.min(p.n - 1, hint + win); }
  let bi = a, bd = Infinity; for (let i = a; i <= b; i++) { const dx = x - p.x[i], dy = y - p.y[i], d = dx * dx + dy * dy; if (d < bd) { bd = d; bi = i; } }
  // Cross-sections turn smoothly from one point to the next, so position along the road has no jumps in tight bends.
  const along = (j: number) => { const u = Math.max(0, j - 1), w = Math.min(p.n - 1, j + 1), ex = p.x[w] - p.x[u], ey = p.y[w] - p.y[u]; return ((x - p.x[j]) * ex + (y - p.y[j]) * ey) / (Math.hypot(ex, ey) || 1); };
  let i = bi, f = along(bi); if (f < 0 && bi > 0) { i = bi - 1; f = along(i); }
  if (i > p.n - 2) { i = p.n - 2; f = along(i); }
  let g = along(i + 1); if (g > 0 && i < p.n - 2) { i++; f = g; g = along(i + 1); }
  const t = Math.max(0, Math.min(1, f - g > 1e-9 ? f / (f - g) : 0));
  const u = Math.max(0, i - 1), w = Math.min(p.n - 1, i + 2), nx = (p.x[i + 1] - p.x[u]) * (1 - t) + (p.x[w] - p.x[i]) * t, ny = (p.y[i + 1] - p.y[u]) * (1 - t) + (p.y[w] - p.y[i]) * t, l = Math.hypot(nx, ny) || 1;
  const dx = x - (p.x[i] + (p.x[i + 1] - p.x[i]) * t), dy = y - (p.y[i] + (p.y[i + 1] - p.y[i]) * t);
  out.i = i; out.t = t; out.d = (-ny * dx + nx * dy) / l; out.dist = Math.hypot(dx, dy); return out;
}

/** Coarse terrain can make a street climb like a wall. Nothing people drive on is steeper than this for long. */
export function level(z: Float64Array, ds: number, max = 0.2): Float64Array { const n = z.length, tol = max * 0.1, up = Float64Array.from(z), dn = Float64Array.from(z), d = max * ds; for (let i = 1; i < n; i++) { up[i] = Math.min(up[i], up[i - 1] + d); dn[i] = Math.max(dn[i], dn[i - 1] - d); } for (let i = n - 2; i >= 0; i--) { up[i] = Math.min(up[i], up[i + 1] + d); dn[i] = Math.max(dn[i], dn[i + 1] - d); } let far = 0; for (let i = 0; i < n; i++) far = Math.max(far, up[i] - z[i], z[i] - up[i]); return far < tol ? z : movingAverage(up.map((v, i) => (v + dn[i]) / 2), Math.max(1, Math.round(6 / ds))); }

/** Terrain surveys show the ground under a bridge or over a tunnel. Where the profile gets steeper than any road, carry the road straight across. */
export function spanGaps(z: Float64Array, ds: number, steep = 0.17): Float64Array {
  const n = z.length, r = Float64Array.from(z), w = Math.max(1, Math.round(2 / ds)), bad = new Int8Array(n), pad = Math.round(8 / ds), join = Math.round(45 / ds);
  for (let i = w; i < n - w; i++) { const g = (z[i + w] - z[i - w]) / (2 * w * ds); if (Math.abs(g) > steep) bad[i] = g > 0 ? 1 : -1; }
  for (let i = 0; i < n; i++) {
    if (!bad[i]) continue; let e = i; const first = bad[i]; for (let j = i; j < Math.min(n, e + join); j++) if (bad[j] && (j - e <= pad || bad[j] !== first)) e = j;
    const a = Math.max(0, i - pad), b = Math.min(n - 1, e + pad), g = (z[b] - z[a]) / ((b - a) * ds); if (Math.abs(g) < steep) for (let j = a; j <= b; j++) r[j] = z[a] + (z[b] - z[a]) * ((j - a) / (b - a)); i = e;
  }
  return r;
}

/** The sharpest bend near an index, with its extent and a radius estimate. */
/** Where a stretch that bends one way all along, from sample i to e, falls into separate turns with an easier part between them. */
export function cutBends(ks: Float64Array, i: number, e: number): number[] {
  const cuts = [i]; let hi = 0, lo = 1e9, at = i;
  for (let j = i; j < e; j++) { const v = Math.abs(ks[j]); if (v > hi) { hi = v; if (at === cuts[cuts.length - 1]) lo = v; } if (v < lo) { lo = v; at = j; } if (hi > 0.012 && lo < hi * 0.3 && v > Math.max(lo * 3, 0.012) && at > cuts[cuts.length - 1]) { cuts.push(at); hi = v; lo = v; at = cuts[cuts.length - 1]; } }
  cuts.push(e); return cuts;
}
export function findCorner(p: RoadPath, at: number, reach = 70): { apex: number; start: number; end: number; radius: number; angle: number; left: boolean } {
  const ks = movingAverage(p.k, 4); let a = at, best = 0;
  for (let i = Math.max(5, at - reach); i < Math.min(p.n - 5, at + reach); i++) { const s = Math.abs(ks[i]) * (1 - 0.4 * (Math.abs(i - at) / reach)); if (s > best) { best = s; a = i; } }
  const sg = Math.sign(ks[a]) || 1, lim = Math.max(0.004, Math.abs(ks[a]) * 0.22); let s = a, e = a, lo = a, hi = a;
  while (lo > 1 && ks[lo - 1] * sg > 0.0025) lo--; while (hi < p.n - 2 && ks[hi] * sg > 0.0025) hi++; const cuts = cutBends(ks, lo, hi), first = Math.max(1, cuts.filter((c) => c <= a).pop() ?? 1), last = Math.min(p.n - 2, cuts.find((c) => c > a) ?? p.n - 2), one = cuts.length < 3;
  while (s > (one ? 1 : first) && ks[s] * sg > lim) s--; while (e < (one ? p.n - 2 : last) && ks[e] * sg > lim) e++;
  let kmax = 0; for (let i = s; i <= e; i++) kmax = Math.max(kmax, Math.abs(ks[i]));
  const mid = Array.from({ length: e - s + 1 }, (_, i) => Math.abs(ks[s + i])).sort((x, y) => y - x), core = mid.slice(0, Math.max(1, Math.round(mid.length * 0.5)));
  return { apex: Math.round((s + e) / 2), start: s, end: e, radius: core.length / core.reduce((x, y) => x + y, 0), angle: Math.abs(p.hdg[e] - p.hdg[s]), left: sg > 0 };
}

/** The same road ridden from the other end. */
export function reversed(r: RoadPath): RoadPath {
  const f = (a: Float64Array, g: (v: number) => number = (v) => v) => Float64Array.from({ length: r.n }, (_, i) => g(a[r.n - 1 - i])); return { ...r, x: f(r.x), y: f(r.y), z: f(r.z), hdg: f(r.hdg, (v) => v + Math.PI), k: f(r.k, (v) => -v), bank: f(r.bank, (v) => -v), hw: f(r.hw) };
}
