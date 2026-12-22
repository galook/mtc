/** How far a human body bends. Works on the ragdoll's points, so each limit moves two points in opposite directions and leaves the body's motion as a whole alone. */
type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a: V3) => Math.sqrt(dot(a, a)), unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix = (a: V3, i: number, b: V3, j: number, c: V3, k: number): V3 => [a[0] * i + b[0] * j + c[0] * k, a[1] * i + b[1] * j + c[1] * k, a[2] * i + b[2] * j + c[2] * k], cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
type Points = Float64Array | Float32Array;
// joint numbers as in J of body.ts, which this file cannot import without going round in a circle
const PELVIS = 0, WAIST = 1, CHEST = 2, NECK = 3, TOP = 4, ARMS = [[5, 6, 7, 1], [11, 12, 13, -1]], LEGS = [[8, 9, 10, 1], [14, 15, 16, -1]];
/** Where the spread of the legs is kept in the list of depths, after the joints and the twist. */ const SPREAD = 18; export const LIMITS = 19;
interface Frame { f: V3; l: V3; u: V3 }
const at = (x: Points, i: number): V3 => [x[i * 3], x[i * 3 + 1], x[i * 3 + 2]], way = (x: Points, a: number, b: number) => unit(sub(at(x, b), at(x, a)));
/** Forward, left and up of the pelvis or the chest. */
function frame(left: V3, up: V3): Frame { const l = unit(left), k = dot(up, l), u = unit([up[0] - l[0] * k, up[1] - l[1] * k, up[2] - l[2] * k]); return { f: cross(l, u), l, u }; }
/** Turn `d` towards `axis` until the angle between them is no more than the one with this cosine. */
function cone(d: V3, axis: V3, cos: number): V3 | null { const c = dot(d, axis); if (c >= cos) return null; let s: V3 = [d[0] - axis[0] * c, d[1] - axis[1] * c, d[2] - axis[2] * c]; if (len(s) < 1e-4) s = cross(axis, Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]); s = unit(s); return mix(axis, cos, s, Math.sqrt(1 - cos * cos), s, 0); }

const hips = (x: Points) => frame(sub(at(x, LEGS[0][0]), at(x, LEGS[1][0])), sub(at(x, WAIST), at(x, PELVIS))), ribs = (x: Points) => frame(sub(at(x, ARMS[0][0]), at(x, ARMS[1][0])), sub(at(x, NECK), at(x, CHEST)));
/** Keep the part of `d` along `axis` between two numbers and turn the rest to make up for it, so the direction moves the short way round. */
function band(d: V3, axis: V3, lo: number, hi: number, spare: V3): V3 { const c = dot(d, axis), C = cl(c, lo, hi); if (C === c) return d; let s: V3 = [d[0] - axis[0] * c, d[1] - axis[1] * c, d[2] - axis[2] * c]; if (len(s) < 1e-4) s = spare; return mix(axis, C, unit(s), Math.sqrt(1 - C * C), s, 0); }
/** Thigh or upper arm against the body: `back` how far it may swing behind, `inn` and `out` across and away from the body, `high` how far up. */
function swing(d: V3, F: Frame, side: number, back: number, inn: number, out: number, high: number): V3 | null {
  const down: V3 = [-F.u[0], -F.u[1], -F.u[2]], L: V3 = [F.l[0] * side, F.l[1] * side, F.l[2] * side]; let w = band(d, F.u, -1, high, F.f); w = band(w, L, -inn, out, down);
  w = band(w, F.f, Math.max(-back, high < 1 ? dot(w, F.u) * 0.9 - Math.max(0, dot(w, L)) * 0.6 : -1), 1, down); return w === d ? null : w;
}
/** Knee or elbow. `bends` is the way the lower half folds; it may not go past straight nor fold right through, and only some way sideways. */
function hinge(up: V3, low: V3, left: V3, bends: 1 | -1, past: number, most: number, sideways: number): V3 | null {
  const k = dot(left, up); let h: V3 = [left[0] - up[0] * k, left[1] - up[1] * k, left[2] - up[2] * k]; const sure = cl((len(h) - 0.35) / 0.3, 0, 1); if (!sure) return null; // the upper half points sideways: which way the joint faces is not known
  h = unit(h); const p = bends > 0 ? cross(up, h) : cross(h, up), a = dot(low, up), b = dot(low, p), c = dot(low, h), t = Math.atan2(b, a), mid = (most - past) / 2; let o = t - mid; if (o > Math.PI) o -= 2 * Math.PI; if (o < -Math.PI) o += 2 * Math.PI; const T = mid + cl(o, -past - mid, most - mid), side = sideways + Math.max(0, Math.sin(T)) * 0.75, C = cl(c, -side, side);
  if (T === mid + o && C === c) return null; const r = Math.sqrt(Math.max(0, 1 - C * C)), w = mix(up, Math.cos(T) * r, p, Math.sin(T) * r, h, C); return sure < 1 ? unit(mix(low, 1 - sure, w, sure, w, 0)) : w;
}
const HIPS = [PELVIS, WAIST, LEGS[0][0], LEGS[1][0]], RIBS = [CHEST, NECK, ARMS[0][0], ARMS[1][0]], LOIN = [WAIST, CHEST], UPPER = [...ARMS, ...LEGS].map(([h, k]) => [h, k]);
/** Every limit in turn: calls `fix` with the two points of a bone, the direction it should have had, the points it is jointed to, and for a knee or elbow the part of the body that decides which way it faces. */
function each(x: Points, fix: (a: number, b: number, want: V3, to: number[], body: number[] | undefined, key: number) => void) {
  let F = hips(x); const go = (a: number, b: number, w: V3 | null, to: number[], body?: number[], key = b) => { if (w) fix(a, b, w, to, body, key); };
  LEGS.forEach(([h, k, a, s], i) => { go(h, k, swing(way(x, h, k), F, s, 0.35, 0.4, 0.7, 0.7), HIPS); go(k, a, hinge(way(x, h, k), way(x, k, a), F.l, -1, 0.02, 2.5, 0.2), UPPER[2 + i], HIPS); });
  const [[lh, lk], [rh, rk]] = LEGS; go(lh, lk, cone(way(x, lh, lk), way(x, rh, rk), -0.17), UPPER[3], HIPS, SPREAD); // no splits
  const v = way(x, WAIST, CHEST); let w = band(v, F.u, 0.45, 1, F.f); w = band(w, F.f, -0.3, 0.85, F.u); w = band(w, F.l, -0.45, 0.45, F.u); if (w !== v) go(WAIST, CHEST, w, HIPS);
  go(CHEST, NECK, cone(way(x, CHEST, NECK), way(x, WAIST, CHEST), 0.78), LOIN); F = ribs(x); go(NECK, TOP, cone(way(x, NECK, TOP), F.u, 0.64), RIBS);
  ARMS.forEach(([h, k, a, s], i) => { go(h, k, swing(way(x, h, k), F, s, 0.65, 0.6, 1, 1), RIBS); go(k, a, hinge(way(x, h, k), way(x, k, a), F.l, 1, 0.12, 2.5, 0.6), UPPER[i], RIBS); });
}
/** How fast points at `R` from their middle turn for the angular momentum `t`. */
function spin(R: V3[], t: V3): V3 {
  let a = 1e-3, b = 1e-3, d = 1e-3, e = 0, f = 0, g = 0; for (const r of R) { a += r[1] * r[1] + r[2] * r[2]; b += r[0] * r[0] + r[2] * r[2]; d += r[0] * r[0] + r[1] * r[1]; e -= r[0] * r[1]; f -= r[0] * r[2]; g -= r[1] * r[2]; }
  const A = b * d - g * g, B = f * g - e * d, C = e * g - b * f, D = a * A + e * B + f * C, E = e * f - a * g; return [(A * t[0] + B * t[1] + C * t[2]) / D, (B * t[0] + (a * d - f * f) * t[1] + E * t[2]) / D, (C * t[0] + E * t[1] + (a * b - e * e) * t[2]) / D];
}
const middle = (x: Points, who: number[]) => { const c: V3 = [0, 0, 0]; for (const i of who) for (let q = 0; q < 3; q++) c[q] += x[i * 3 + q] / who.length; return c; };
/** Turn a group of points about its middle by the torque `t`, without moving the middle. */
function turn(x: Points, who: number[], t: V3) { const c = middle(x, who), R = who.map((i) => sub(at(x, i), c)), w = spin(R, t); who.forEach((i, n) => { const m = cross(w, R[n]); for (let q = 0; q < 3; q++) x[i * 3 + q] += m[q]; }); }
/** Angle between shoulders and hips, seen along the spine. */
function twist(x: Points): { v: V3; a: number } { const v = way(x, PELVIS, NECK), flat = (d: V3) => { const k = dot(d, v); return unit([d[0] - v[0] * k, d[1] - v[1] * k, d[2] - v[2] * k]); }, a = flat(sub(at(x, LEGS[0][0]), at(x, LEGS[1][0]))), b = flat(sub(at(x, ARMS[0][0]), at(x, ARMS[1][0]))); return { v, a: Math.atan2(dot(cross(a, b), v), dot(a, b)) }; }
const TWIST = 0.8;

/** How far each joint is past its limit, in metres at the end of its bone; after the joints come the twist of the spine in radians and how far the legs are apart. */
export function depths(x: Points, out: Float64Array) { out.fill(0); each(x, (a, b, want, _to, _body, key) => { const A = at(x, a), B = at(x, b), l = len(sub(B, A)); out[key] = Math.hypot(A[0] + want[0] * l - B[0], A[1] + want[1] * l - B[1], A[2] + want[2] * l - B[2]); }); out[17] = Math.max(0, Math.abs(twist(x).a) - TWIST); return out; }
/**
 * Turn joints back towards their limits, by a share `k` of what is over and at most `most` metres each.
 * With `from`, the depths a step ago, only what has been added since is taken back: that stops a joint at its limit without pushing it away again.
 */
export function limit(x: Points, k: number, most: number, from?: Float64Array) {
  // a joint pushes both sides: what turns the bone one way turns what it is jointed to the other way, or the body would spin itself up
  each(x, (a, b, want, to, body, key) => { const A = at(x, a), B = at(x, b), n = sub(B, A), l = len(n), d: V3 = [want[0] * l - n[0], want[1] * l - n[1], want[2] * l - n[2]], m = len(d), go = Math.min(most, k * (m - (from ? from[key] : 0))); if (go <= 0 || m < 1e-9) return; const g = (0.5 * go) / m; for (let q = 0; q < 3; q++) { x[b * 3 + q] += d[q] * g; x[a * 3 + q] -= d[q] * g; } const t = cross(n, d); let r: V3 = [-t[0] * g, -t[1] * g, -t[2] * g];
    if (body) { const e = way(x, to[0], to[1]), k = dot(r, e), s: V3 = [e[0] * k, e[1] * k, e[2] * k]; turn(x, body, s); r = sub(r, s); } // a single bone cannot be twisted, so that share goes on to the hips or shoulders
    turn(x, to, r); });
  const t = twist(x), over = Math.abs(t.a) - TWIST - (from ? from[17] : 0); if (over > 0) { const g = Math.min(most * 5, over * k) * Math.sign(t.a) * 0.02; turn(x, RIBS, [-t.v[0] * g, -t.v[1] * g, -t.v[2] * g]); turn(x, HIPS, [t.v[0] * g, t.v[1] * g, t.v[2] * g]); }
}
/** Flesh and clothes: limbs do not flap freely. Takes out how a middle joint moves against the two beside it, which leaves tumbling as a whole alone. */
export function soften(x: Float64Array, o: Float64Array, k: number) {
  for (const [a, b, c] of [...ARMS, ...LEGS, [WAIST, CHEST, NECK], [CHEST, NECK, TOP]]) for (let q = 0; q < 3; q++) { const v = (i: number) => x[i * 3 + q] - o[i * 3 + q], d = v(b) - (v(a) + v(c)) / 2; o[b * 3 + q] += (d * k * 2) / 3; o[a * 3 + q] -= (d * k) / 3; o[c * 3 + q] -= (d * k) / 3; }
}
/** Energy of motion about the body's own middle. */
export function stir(x: Float64Array, o: Float64Array) { const n = x.length / 3; let e = 0; for (let q = 0; q < 3; q++) { let m = 0; for (let i = q; i < x.length; i += 3) m += (x[i] - o[i]) / n; for (let i = q; i < x.length; i += 3) e += (x[i] - o[i] - m) ** 2; } return e; }
/** Joints and bones can take energy out of a tumble but never put any in. If there is more than `e`, calm how the limbs move against each other and leave the tumbling as a whole alone. */
export function tame(x: Float64Array, o: Float64Array, e: number) {
  if (stir(x, o) <= e) return; const all = Array.from({ length: x.length / 3 }, (_, i) => i), c = middle(x, all), m = sub(c, middle(o, all)), R = all.map((i) => sub(at(x, i), c)), V = all.map((i) => sub(sub(at(x, i), at(o, i)), m)), L: V3 = [0, 0, 0]; all.forEach((i) => { const l = cross(R[i], V[i]); for (let q = 0; q < 3; q++) L[q] += l[q]; });
  const w = spin(R, L), W = R.map((r) => cross(w, r)); let whole = 0, own = 0; all.forEach((i) => { whole += dot(W[i], W[i]); const u = sub(V[i], W[i]); own += dot(u, u); }); const k = Math.sqrt(Math.max(0, e - whole) / Math.max(own, 1e-12)), g = whole > e ? Math.sqrt(e / whole) : 1;
  all.forEach((i) => { for (let q = 0; q < 3; q++) o[i * 3 + q] = x[i * 3 + q] - m[q] - W[i][q] * g - (V[i][q] - W[i][q]) * Math.min(1, k); });
}
/** How far the worst joint is past its limit, in degrees. */
export function strain(x: Points): number { let w = 0; each(x, (a, b, want) => { w = Math.max(w, Math.acos(cl(dot(way(x, a, b), want), -1, 1))); }); return (Math.max(w, Math.abs(twist(x).a) - TWIST) * 180) / Math.PI; }
