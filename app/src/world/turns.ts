import type { OsmWay } from './geo';
import { cutBends, ease, headingsAndCurvature, movingAverage, resample, smooth } from './road';

/**
 * Finds the turn someone means when they point at a map: a bend in a road, a corner from one road
 * into another at a junction, or a way round a roundabout. No drawing and no network in here.
 */
type P = [number, number];
export interface Turn {
  /** The whole road to ride, and which points of it are on a bridge or in a tunnel */ pts: P[]; bridge: boolean[]; way: OsmWay; /** Road names on the way in and out */ names: [string, string]; kind: 'bend' | 'corner' | 'roundabout' | 'straight';
  /** Middle of the turn */ at: P; radius: number; /** [rad] */ angle: number; left: boolean; /** Headings on the way in and out [rad], east is 0 */ from: number; to: number;
  /** Metres from the pointer to the turn */ dist: number; /** The turn itself with some road either side, for drawing on the map */ show: P[];
}
export const NO = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'bridleway', 'corridor', 'construction', 'proposed', 'platform', 'raceway_proposed', 'elevator', 'via_ferrata']);
export const rideable = (w: OsmWay) => !!w.tags.highway && !NO.has(w.tags.highway) && w.pts.length > 1 && w.tags.area !== 'yes';
const minor = (w: OsmWay) => /service|track/.test(w.tags.highway), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), oneway = (w: OsmWay) => (w.tags.oneway === '-1' ? -1 : /^(yes|true|1)$/.test(w.tags.oneway ?? '') || /roundabout|circular/.test(w.tags.junction ?? '') || (w.tags.highway === 'motorway' && w.tags.oneway !== 'no') ? 1 : 0);

interface Arm { to: number; w: OsmWay; /** 1 when leaving along the way's own direction */ dir: number }
class Net {
  adj = new Map<number, Arm[]>(); pos = new Map<number, P>();
  constructor(public ways: OsmWay[]) { for (const w of ways) w.nodes.forEach((n, i) => { this.pos.set(n, w.pts[i]); const a = this.adj.get(n) ?? this.adj.set(n, []).get(n)!; if (i) a.push({ to: w.nodes[i - 1], w, dir: -1 }); if (i < w.nodes.length - 1) a.push({ to: w.nodes[i + 1], w, dir: 1 }); }); }
  head(a: number, b: number) { const p = this.pos.get(a)!, q = this.pos.get(b)!; return Math.atan2(q[1] - p[1], q[0] - p[0]); }
  len(a: number, b: number) { const p = this.pos.get(a)!, q = this.pos.get(b)!; return Math.hypot(q[1] - p[1], q[0] - p[0]); }
  /** Heading of an arm a little way out, where map drawing quirks at the junction no longer matter. */
  armHead(n: number, arm: Arm, out = 14) { let a = n, b = arm.to, w = arm.w, L = this.len(a, b); while (L < out) { const c = this.next(a, b, w); if (!c) break; a = b; b = c.to; w = c.w; L += this.len(a, b); } const p = this.pos.get(n)!, q = this.pos.get(b)!; return Math.hypot(q[0] - p[0], q[1] - p[1]) > 2 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : this.head(n, arm.to); }
  /** The arm a rider would call "the same road". */
  next(prev: number, cur: number, w: OsmWay): Arm | null {
    const h = this.head(prev, cur); let best: Arm | null = null, bs = 0.4;
    for (const a of this.adj.get(cur) ?? []) { if (a.to === prev) continue; const c = Math.cos(this.head(cur, a.to) - h), t = w.tags, u = a.w.tags, s = 1.6 * c + (a.w === w ? 1.4 : 0) + (t.ref && t.ref === u.ref ? 2 : 0) + (t.name && t.name === u.name ? 1.5 : 0) + (t.highway === u.highway ? 1 : 0) - (c < -0.75 ? 2 : 0); if (s > bs) { bs = s; best = a; } }
    return best;
  }
  /** Follow the road from prev through cur for about L metres. */
  walk(prev: number, cur: number, w: OsmWay, L: number, stop?: Set<number>): { nodes: number[]; ws: OsmWay[] } {
    const nodes = [cur], ws: OsmWay[] = [], seen = new Set([prev, cur]); let l = 0; while (l < L) { const a = this.next(prev, cur, w); if (!a || seen.has(a.to) || stop?.has(a.to)) break; l += this.len(cur, a.to); prev = cur; cur = a.to; w = a.w; seen.add(cur); nodes.push(cur); ws.push(w); } return { nodes, ws };
  }
  /** The ring this piece of road belongs to, in riding order, or null. */
  ring(a: number, b: number, w: OsmWay): number[] | null {
    if (oneway(w) === 0 && !/roundabout|circular/.test(w.tags.junction ?? '') && w.tags.highway !== 'residential') return null;
    const r = [a, b]; let L = this.len(a, b), turn = 0, p = a, c = b, u = w; for (let g = 0; g < 300 && L < 420; g++) {
      const h = this.head(p, c); let best: Arm | null = null, bs = -9; for (const x of this.adj.get(c) ?? []) { if (x.to === p) continue; const d = wrap(this.head(c, x.to) - h); if (Math.abs(d) > 1.35) continue; const s = (x.w === u ? 2 : 0) + (x.w.tags.highway === u.tags.highway ? 1 : 0) + (x.w.tags.junction && x.w.tags.junction === u.tags.junction ? 3 : 0) + (oneway(x.w) === oneway(u) && oneway(u) ? 1 : 0) + (turn ? Math.sign(turn) * d * 1.5 : 0); if (s > bs) { bs = s; best = x; } }
      if (!best) return null; turn += wrap(this.head(c, best.to) - h); L += this.len(c, best.to); p = c; c = best.to; u = best.w;
      if (c === a) { turn += wrap(this.head(a, b) - this.head(p, a)); let s = 0; for (let i = 0; i < r.length; i++) { const q = this.pos.get(r[i])!, z = this.pos.get(r[(i + 1) % r.length])!; s += q[0] * z[1] - z[0] * q[1]; } return Math.abs(Math.abs(turn) - 2 * Math.PI) < 0.4 && (4 * Math.PI * Math.abs(s / 2)) / (L * L) > 0.72 ? r : null; }
      if (r.includes(c)) return null; r.push(c);
    } return null;
  }
}

/** Maps draw a street corner as one sharp point. Replace it by the arc a vehicle drives. */
export function roundCorners(pts: P[], br: boolean[], want = 9): { pts: P[]; br: boolean[] } {
  const o: P[] = [], b: boolean[] = [], n = pts.length, L = (i: number, j: number) => Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]); let used = 0;
  for (let i = 0; i < n; i++) {
    if (!i || i === n - 1) { o.push(pts[i]); b.push(br[i]); continue; }
    const h0 = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]), h1 = Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]), d = wrap(h1 - h0), A = Math.abs(d), l0 = L(i - 1, i) - used, l1 = L(i, i + 1); used = 0;
    if (A < 0.6 || l0 < 2 || l1 < 2) { o.push(pts[i]); b.push(br[i]); continue; }
    const tan = Math.tan(Math.min(A, 2.7) / 2), T = Math.min(want * tan, l0 * 0.9, l1 * (i === n - 2 ? 0.9 : 0.48), 22), R = T / tan, cx = pts[i][0] - Math.cos(h0) * T - Math.sin(h0) * R * Math.sign(d), cy = pts[i][1] - Math.sin(h0) * T + Math.cos(h0) * R * Math.sign(d), m = Math.max(2, Math.ceil((A * R) / 1.5)); for (let k = 0; k <= m; k++) { const a = h0 + (d * k) / m; o.push([cx + Math.sin(a) * R * Math.sign(d), cy - Math.cos(a) * R * Math.sign(d)]); b.push(br[i]); } used = T;
  }
  return { pts: o, br: b };
}

/** The centre line as it will be ridden, before the terrain survey has a say. */
export function centreLine(pts: P[]): { x: Float64Array; y: Float64Array } { const { x, y } = resample(pts.map((p) => p[0]), pts.map((p) => p[1]), 1), r = resample(smooth(x, 700), smooth(y, 700), 1); return ease(r.x, r.y, RMIN); }
/** Tightest centre line that is built [m]. The bike itself runs wider than this, on the outside of the bend. */
export const RMIN = 4.8;

const nets = new WeakMap<OsmWay[], Net>(), netOf = (all: OsmWay[]) => { let n = nets.get(all); if (!n) nets.set(all, (n = new Net(all.filter(rideable)))); return n; };
interface Path { pts: P[]; br: boolean[]; ws: OsmWay[]; nodes: number[] }
const chain = (N: Net, back: { nodes: number[]; ws: OsmWay[] }, mid: OsmWay[], fwd: { nodes: number[]; ws: OsmWay[] }): Path => { const nodes = [...back.nodes].reverse().concat(fwd.nodes), ws = [...back.ws].reverse().concat(mid, fwd.ws); const on = (w?: OsmWay) => !!(w && (w.tags.bridge || w.tags.tunnel)); return { nodes, ws, pts: nodes.map((n) => N.pos.get(n)!), br: nodes.map((_, i) => on(ws[i - 1]) || on(ws[i])) }; };
const turnBack = (p: Path): Path => ({ pts: [...p.pts].reverse(), br: [...p.br].reverse(), ws: [...p.ws].reverse(), nodes: [...p.nodes].reverse() });
/** -1 when riding this path here would go against a one-way street. */
const legal = (N: Net, p: Path, i: number) => { const w = p.ws[Math.max(0, Math.min(p.ws.length - 1, i))], o = oneway(w); if (!o) return 0; const a = p.nodes[Math.min(i, p.nodes.length - 2)], b = p.nodes[Math.min(i, p.nodes.length - 2) + 1], arm = (N.adj.get(a) ?? []).find((q) => q.to === b && q.w === w); return arm ? arm.dir * o : 0; };

export interface Bend { s: number; e: number; apex: number; radius: number; angle: number; left: boolean; d: number }
/** All bends along a line sampled every metre, with how far each is from a point. */
export function bendsOf(x: Float64Array, y: Float64Array, px: number, py: number): Bend[] {
  const n = x.length, { hdg, k } = headingsAndCurvature(x, y), ks = movingAverage(k, 4), out: Bend[] = [];
  for (let i = 2; i < n - 2; ) {
    if (Math.abs(ks[i]) < 0.0025) { i++; continue; } const sg = Math.sign(ks[i]); let e = i; while (e < n - 2 && ks[e] * sg > 0.0025) e++;
    // two bends the same way with an easier stretch between them are two turns
    const cuts = cutBends(ks, i, e);
    for (let c = 1; c < cuts.length; c++) { let s = cuts[c - 1], t = cuts[c], m = 0; for (let j = s; j < t; j++) m = Math.max(m, Math.abs(ks[j])); while (s < t && Math.abs(ks[s]) < m * 0.2) s++; while (t > s && Math.abs(ks[t]) < m * 0.2) t--; const angle = Math.abs(hdg[t] - hdg[s]); if (angle < 0.2 || m < 1 / 500) continue; const v = Array.from(ks.slice(s, t + 1), Math.abs).sort((p, q) => q - p).slice(0, Math.max(1, (t - s + 1) >> 1)); let d = 1e9; for (let j = s; j <= t; j++) d = Math.min(d, Math.hypot(x[j] - px, y[j] - py)); out.push({ s, e: t, apex: (s + t) >> 1, radius: v.length / v.reduce((p, q) => p + q, 0), angle, left: sg > 0, d }); }
    i = e + 1;
  }
  return out;
}

/** Headings before and after a turn. `to` counts on from `from`, so its sign tells which way the turn goes, also for nearly full circles. */
export interface Hint { from: number; to: number }
/** Same headings, but turning the opposite way to get there. */
export const otherWay = (h: Hint, left: boolean) => Math.abs(h.to - h.from) > 1.5 && h.to > h.from !== left;
/**
 * The turn nearest to (x, y), looking no further than `reach` metres. `hint` names the headings of a turn picked
 * before, so that the same one is found again in more detailed data. `side` is the side people drive on.
 */
export function pickTurn(all: OsmWay[], x: number, y: number, reach: number, o: { hint?: Hint; side?: 'left' | 'right'; length?: number } = {}): Turn | null {
  const N = netOf(all), ways = N.ways, LEN = o.length ?? 420; let best: Turn | null = null, bs = 1e9;
  const near: { a: number; b: number; w: OsmWay; d: number }[] = []; for (const w of ways) for (let i = 1; i < w.pts.length; i++) { const [ax, ay] = w.pts[i - 1], ex = w.pts[i][0] - ax, ey = w.pts[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(ax + ex * t - x, ay + ey * t - y); if (d < reach + 12) near.push({ a: w.nodes[i - 1], b: w.nodes[i], w, d }); }
  near.sort((p, q) => p.d - q.d); if (!near.length) return null; const main = near.some((q) => q.d < 9 && !minor(q.w)), small = main ? 5 : 0.4;
  const offer = (path: Path, kind: Turn['kind'], b: Bend | null, c: { x: Float64Array; y: Float64Array }, extra: number, at?: number) => {
    const n = c.x.length, m = b ? b.apex : at!, { hdg } = headingsAndCurvature(c.x, c.y), i0 = Math.max(0, (b ? b.s : m) - 6), i1 = Math.min(n - 1, (b ? b.e : m) + 6); let from = hdg[i0], to = hdg[i1], left = b?.left ?? false, flip = false;
    // ride it the legal way round, or the way that was picked
    let k = 0, bd = 1e9; path.nodes.forEach((q, i) => { const p = N.pos.get(q)!, d = Math.hypot(p[0] - c.x[m], p[1] - c.y[m]); if (d < bd) { bd = d; k = i; } }); const law = legal(N, path, k) + legal(N, path, k - 1);
    if (o.hint) flip = Math.cos(from + Math.PI - o.hint.to) + Math.cos(to + Math.PI - o.hint.from) > Math.cos(from - o.hint.from) + Math.cos(to - o.hint.to); else flip = law < 0; if (flip) { [from, to] = [to + Math.PI, from + Math.PI]; left = !left; path = turnBack(path); }
    const h = o.hint ? (Math.abs(wrap(from - o.hint.from)) + Math.abs(wrap(to - o.hint.to))) * 25 + (otherWay(o.hint, left) ? 40 : 0) : 0, dist = b ? b.d : Math.hypot(c.x[m] - x, c.y[m] - y), score = dist + extra + h; if (score >= bs) return;
    const s0 = Math.max(0, (b ? b.s : m) - 22), s1 = Math.min(n - 1, (b ? b.e : m) + 22), show = Array.from({ length: s1 - s0 + 1 }, (_, i): P => [c.x[s0 + i], c.y[s0 + i]]); if (flip) show.reverse();
    bs = score; const K = flip ? path.nodes.length - 1 - k : k, nm = (i: number) => { const q = path.ws[Math.max(0, Math.min(path.ws.length - 1, i))].tags; return q.name ?? q.ref ?? ''; }, w = path.ws[Math.max(0, Math.min(path.ws.length - 1, flip ? path.nodes.length - 1 - k : k))]; best = { pts: path.pts, bridge: path.br, way: w, names: [nm(K - 1), nm(K)], kind, at: [c.x[m], c.y[m]], radius: b?.radius ?? 9999, angle: b?.angle ?? 0, left, from: wrap(from), to: wrap(from) + to - from, dist, show };
  };
  // 1. the roads that pass here, each followed both ways
  const done = new Set<string>(), key = (a: number, b: number) => (a < b ? `${a}/${b}` : `${b}/${a}`), natural = new Set<string>(); let straight: (() => void) | null = null, roads = 0;
  const rounded = (p: Path): Path => { const r = roundCorners(p.pts, p.br); return { ...p, pts: r.pts, br: r.br }; };
  for (const q of near) {
    if (done.has(key(q.a, q.b)) || roads >= 24) continue; if (roads && (q.d > reach || q.d > bs + 4)) break; roads++; const ring = N.ring(q.a, q.b, q.w); if (ring) { for (let i = 0; i < ring.length; i++) done.add(key(ring[i], ring[(i + 1) % ring.length])); roundabout(ring); continue; }
    const f = N.walk(q.a, q.b, q.w, LEN), b = N.walk(q.b, q.a, q.w, LEN, new Set(f.nodes)), p = chain(N, b, [q.w], f); for (let i = 1; i < p.nodes.length; i++) { done.add(key(p.nodes[i - 1], p.nodes[i])); if (i > 1) natural.add(`${key(p.nodes[i - 2], p.nodes[i])}@${p.nodes[i - 1]}`); }
    const r = rounded(p), local = window(r.pts, x, y, 130), c = centreLine(local), dull = minor(q.w) && main ? 7 : 0; for (const v of bendsOf(c.x, c.y, x, y)) if (v.d <= reach) offer(r, 'bend', v, c, dull + (v.angle < 0.45 ? 7 : v.angle < 0.8 ? 2 : 0) + (v.radius > 150 ? 4 : 0));
    straight ??= () => { let m = 0, bd = 1e9; for (let i = 0; i < c.x.length; i++) { const d = Math.hypot(c.x[i] - x, c.y[i] - y); if (d < bd) { bd = d; m = i; } } const far = bendsOf(c.x, c.y, x, y).filter((v) => v.angle > 0.3).sort((p, q) => p.d - q.d)[0]; if (far) offer(r, 'bend', far, c, 0); else offer(r, 'straight', null, c, 0, m); };
  }
  // 2. corners from one road into another
  const spots = new Set<number>(); for (const q of near) for (const n of [q.a, q.b]) { const p = N.pos.get(n)!; if (Math.hypot(p[0] - x, p[1] - y) < reach + 14 && (N.adj.get(n)?.length ?? 0) > 2) spots.add(n); }
  for (const n of [...spots].sort((a, b) => dist2(N.pos.get(a)!, x, y) - dist2(N.pos.get(b)!, x, y)).slice(0, 14)) {
    if (Math.sqrt(dist2(N.pos.get(n)!, x, y)) > bs + 16) break;
    const arms = N.adj.get(n)!; for (let i = 0; i < arms.length; i++) for (let j = i + 1; j < arms.length; j++) {
      const a = arms[i], b = arms[j]; if (natural.has(`${key(a.to, b.to)}@${n}`)) continue; const turn = Math.abs(wrap(N.armHead(n, b) - N.armHead(n, a) - Math.PI)); if (turn < 0.55 || turn > 2.75) continue;
      const ina = -a.dir * oneway(a.w), outa = -ina, inb = -b.dir * oneway(b.w), ab = ina >= 0 && -inb >= 0, ba = inb >= 0 && outa >= 0; const law = ab || ba; // against the traffic signs is possible too, just not the first guess
      const wa = N.walk(n, a.to, a.w, LEN, new Set([b.to])), wb = N.walk(n, b.to, b.w, LEN, new Set(wa.nodes)); const p = chain(N, { nodes: [n, ...wa.nodes], ws: [a.w, ...wa.ws] }, [], { nodes: wb.nodes, ws: [b.w, ...wb.ws] }), q = N.pos.get(n)!, r = rounded(ab || !law ? p : turnBack(p)), c = centreLine(window(r.pts, q[0], q[1], 80));
      const v = bendsOf(c.x, c.y, x, y).filter((u) => Math.min(...[u.s, u.apex, u.e].map((m) => Math.hypot(c.x[m] - q[0], c.y[m] - q[1]))) < 24).sort((p, q) => q.angle - p.angle)[0]; if (v && v.d <= reach) offer(r, 'corner', v, c, 0.6 + (minor(a.w) ? small : 0) + (minor(b.w) ? small : 0) + (v.angle < 0.8 ? 3 : 0) + (law ? 0 : 2.5));
    }
  }
  if (!best && straight) straight(); return best;

  /** In at one arm, past the pointer, out at another. */
  function roundabout(ring: number[]) {
    const m = ring.length; let area = 0; for (let i = 0; i < m; i++) { const a = N.pos.get(ring[i])!, b = N.pos.get(ring[(i + 1) % m])!; area += a[0] * b[1] - b[0] * a[1]; }
    const way = N.adj.get(ring[0])!.find((a) => a.to === ring[1])!, ow = oneway(way.w) * way.dir, ccw = area > 0; if (ow ? ow < 0 : ccw !== ((o.side ?? 'right') === 'right')) ring = [ring[0], ...ring.slice(1).reverse()];
    const inR = new Set(ring), S = [0]; for (let i = 0; i < m; i++) S.push(S[i] + N.len(ring[i], ring[(i + 1) % m])); const L = S[m]; let at = 0, bd = 1e9; for (let i = 0; i < m; i++) { const a = N.pos.get(ring[i])!, b = N.pos.get(ring[(i + 1) % m])!, ex = b[0] - a[0], ey = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(a[0] + ex * t - x, a[1] + ey * t - y); if (d < bd) { bd = d; at = S[i] + (S[i + 1] - S[i]) * t; } }
    const arms: { i: number; a: Arm }[] = []; ring.forEach((n, i) => { for (const a of N.adj.get(n)!) if (!inR.has(a.to)) arms.push({ i, a }); }); const picks: { u: (typeof arms)[0]; v: (typeof arms)[0]; c: number }[] = [];
    for (const u of arms) for (const v of arms) { if (u === v || (oneway(u.a.w) && oneway(u.a.w) * u.a.dir > 0) || (oneway(v.a.w) && oneway(v.a.w) * v.a.dir < 0)) continue; const arc = (((S[v.i] - S[u.i]) % L) + L) % L || (u.i === v.i ? 0 : L), pos = (((at - S[u.i]) % L) + L) % L; if ((pos > arc && !o.hint) || arc < L * 0.14) continue; const c = Math.abs(arc / L - 0.45) * 60 + (minor(u.a.w) ? 15 : 0) + (minor(v.a.w) ? 15 : 0) + (pos < 3 || arc - pos < 3 ? 6 : 0); picks.push({ u, v, c }); }
    // the most natural way through, or when the headings are known, the one that fits them
    for (const { u, v } of picks.sort((p, q) => p.c - q.c).slice(0, o.hint ? 20 : 1)) { const arc: number[] = []; for (let i = u.i; ; i = (i + 1) % m) { arc.push(ring[i]); if (i === v.i) break; }
    const wa = N.walk(arc[0], u.a.to, u.a.w, LEN, inR), wb = N.walk(arc[arc.length - 1], v.a.to, v.a.w, LEN, new Set([...inR, ...wa.nodes])), mid = arc.slice(1).map((n, i) => N.adj.get(arc[i])!.find((q) => q.to === n)!.w);
    const p = chain(N, { nodes: wa.nodes, ws: wa.ws }, [u.a.w], { nodes: [...arc, ...wb.nodes], ws: [...mid, v.a.w, ...wb.ws] }), r = rounded(p), c = centreLine(window(r.pts, x, y, 150)); for (const b of bendsOf(c.x, c.y, x, y).sort((p, q) => p.d - q.d).slice(0, o.hint ? 4 : 1)) if (b.d <= reach + 4) offer(r, 'roundabout', b, c, 0); }
  }
}
const dist2 = (p: P, x: number, y: number) => (p[0] - x) ** 2 + (p[1] - y) ** 2;
/** The stretch of a line within `half` metres along it of the point nearest (x, y). */
function window(pts: P[], x: number, y: number, half: number): P[] {
  let bi = 0, bd = 1e18, bt = 0; for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], ex = pts[i][0] - ax, ey = pts[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1))), d = (ax + ex * t - x) ** 2 + (ay + ey * t - y) ** 2; if (d < bd) { bd = d; bi = i; bt = t; } }
  const mid: P = [pts[bi - 1][0] + (pts[bi][0] - pts[bi - 1][0]) * bt, pts[bi - 1][1] + (pts[bi][1] - pts[bi - 1][1]) * bt], go = (from: number, step: number): P[] => { const o: P[] = []; let p = mid, L = 0; for (let i = from; i >= 0 && i < pts.length; i += step) { const d = Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]); if (L + d >= half) { const t = (half - L) / d; o.push([p[0] + (pts[i][0] - p[0]) * t, p[1] + (pts[i][1] - p[1]) * t]); break; } if (d > 0.05) o.push(pts[i]); L += d; p = pts[i]; } return o; };
  const a = go(bi - 1, -1).reverse(), b = go(bi, 1), l = a[a.length - 1], f = b[0]; return [...a, ...((l && Math.hypot(l[0] - mid[0], l[1] - mid[1]) < 0.05) || (f && Math.hypot(f[0] - mid[0], f[1] - mid[1]) < 0.05) ? [] : [mid]), ...b];
}

/** The part of a turn's road inside a square around `mid`, as an even centre line with room to roll up to the turn and away from it. */
export function roadLine(t: Pick<Turn, 'pts' | 'bridge' | 'at' | 'radius' | 'angle'>, half: number, mid: P = [0, 0]): { x: Float64Array; y: Float64Array; pts: P[]; br: boolean[] } {
  const d: P[] = [], b: boolean[] = []; t.pts.forEach((p, i) => { if (i) { const q = t.pts[i - 1], n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 6); for (let k = 1; k < n; k++) { d.push([q[0] + ((p[0] - q[0]) * k) / n, q[1] + ((p[1] - q[1]) * k) / n]); b.push(t.bridge[i - 1] && t.bridge[i]); } } d.push(p); b.push(t.bridge[i]); });
  let c = 0, bd = 1e18; d.forEach((p, i) => { const e = dist2(p, t.at[0], t.at[1]); if (e < bd) { bd = e; c = i; } }); let s = c, e = c; const ok = (p: P) => Math.abs(p[0] - mid[0]) < half && Math.abs(p[1] - mid[1]) < half; while (s > 0 && ok(d[s - 1])) s--; while (e < d.length - 1 && ok(d[e + 1])) e++;
  const pts = d.slice(s, e + 1), br = b.slice(s, e + 1);
  // dead ends and short streets: carry the road straight on, so there is space to set off and to stop
  const trim = (front: boolean) => { // a loop just before the turn, with nothing before it, leaves nowhere to set off from
    const q = front ? pts : [...pts].reverse(), m = q.findIndex((p) => dist2(p, t.at[0], t.at[1]) < 400); if (m < 4) return; let L = 0; for (let i = 1; i <= m; i++) L += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); if (L > 75) return;
    const h = (i: number) => Math.atan2(q[i][1] - q[i - 1][1], q[i][0] - q[i - 1][0]); for (let i = m - 1; i > 1; i--) { let l = 0, a = 0; for (let j = i; j > 1 && l < 22; j--) { l += Math.hypot(q[j][0] - q[j - 1][0], q[j][1] - q[j - 1][1]); a += wrap(h(j) - h(j - 1)); } if (Math.abs(a) > 1.9) { if (front) { pts.splice(0, i - 1); br.splice(0, i - 1); } else { pts.length -= i - 1; br.length -= i - 1; } return; } } };
  const apart = () => { // the way in or out must not run across the rest of the road; the turn itself may, on a spiral ramp
    const A = [0]; for (let i = 1; i < pts.length; i++) A.push(A[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); let m = 0, bd = 1e18; pts.forEach((p, i) => { const e = dist2(p, t.at[0], t.at[1]); if (e < bd) { bd = e; m = i; } });
    const own = Math.min(90, (t.radius < 900 ? t.radius * t.angle : 0) / 2 + 18), side = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), hits = (i: number, j: number) => { const a = pts[i], b = pts[i + 1], c = pts[j], e = pts[j + 1]; return side(a, b, c) * side(a, b, e) < 0 && side(c, e, a) * side(c, e, b) < 0; };
    let lo = 0, hi = pts.length - 1; for (let i = m; i >= 0 && !lo; i--) if (A[m] - A[i] > own) for (let j = i + 2; j < pts.length - 1; j++) if (hits(i, j)) { lo = i + 1; while (lo < m && A[lo] - A[i] < 10) lo++; break; }
    for (let j = m; j < pts.length - 1 && hi === pts.length - 1; j++) if (A[j] - A[m] > own) for (let i = lo; i < j - 1; i++) if (hits(i, j)) { hi = j; while (hi > m && A[j + 1] - A[hi] < 10) hi--; break; }
    if (lo || hi < pts.length - 1) { const P2 = pts.slice(lo, hi + 1), B2 = br.slice(lo, hi + 1); pts.splice(0, pts.length, ...P2); br.splice(0, br.length, ...B2); } };
  apart(); trim(true); trim(false);
  const tail = (need: number, front: boolean) => { let L = 0; const q = front ? pts : [...pts].reverse(), m = q.findIndex((p) => dist2(p, t.at[0], t.at[1]) < 36 * 36); for (let i = 1; i <= Math.max(1, m); i++) L += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); const have = m <= 0 ? 0 : L; let more = need - have; if (q.length < 2) return; // a street that begins inside a curve gives no straight to set off from
    if (have < 70 && q.length > 3) { const h0 = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]); let l = 0, far = 0; for (let i = 1; i < q.length && l < 18; i++) { l += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); far = Math.max(far, Math.abs(wrap(Math.atan2(q[i][1] - q[i - 1][1], q[i][0] - q[i - 1][0]) - h0))); } if (far > 0.2) more = Math.max(more, 18); }
    if (more <= 0) return; const k = Math.min(q.length - 1, 2), h = Math.atan2(q[0][1] - q[k][1], q[0][0] - q[k][0]), o: P[] = []; for (let u = 6; u < more + 6; u += 6) o.push([q[0][0] + Math.cos(h) * u, q[0][1] + Math.sin(h) * u]); if (front) { pts.unshift(...o.reverse()); br.unshift(...o.map(() => false)); } else { pts.push(...o); br.push(...o.map(() => false)); } };
  tail(34, true); tail(28, false); const { x, y } = resample(pts.map((p) => p[0]), pts.map((p) => p[1]), 1); return { x: smooth(x, 350), y: smooth(y, 350), pts, br };
}

/** Tight bends are built wider than the road before them, because vehicles cut in. Adds that width where the map gives only one width for the whole road. */
export function widen(r: { n: number; k: Float64Array; hw: Float64Array; half: number }) { const add = new Float64Array(r.n); for (let i = 0; i < r.n; i++) add[i] = Math.max(0, Math.min(1.5, (Math.abs(r.k[i]) - 0.045) * 14)); const w = movingAverage(movingAverage(Float64Array.from({ length: r.n }, (_, i) => { let m = 0; for (let j = Math.max(0, i - 5); j <= Math.min(r.n - 1, i + 5); j++) m = Math.max(m, add[j]); return m; }), 4), 4); for (let i = 0; i < r.n; i++) r.hw[i] = Math.max(r.hw[i], r.half + w[i]); }

/** What a turn is called in the app: "172° left, 14 m radius". */
export const describe = (t: { kind: Turn['kind']; angle: number; left: boolean; radius: number }) => (t.kind === 'straight' || t.angle < 0.12 ? 'Straight road' : `${Math.round((t.angle * 180) / Math.PI)}° ${t.left ? 'left' : 'right'}, ${Math.round(t.radius)} m radius`);
