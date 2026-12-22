/** Finds the roof that explains the measured heights over a building. No graphics, so it runs in tests. */
export type P2 = [number, number];
/** A sloping plane, z = a x + b y + c. A plain roof is the lowest of its planes at every point. */
export type Plane = [number, number, number];
export type Shape = 'flat' | 'shed' | 'gable' | 'hip' | 'mansard' | 'pieces';
/** A roof too irregular for one shape: square cells, each belonging to one of the planes. The grid is turned to the building, along `ux`, `uy`, so steps in the roof run straight. */
export interface Pieces { x0: number; y0: number; ux: number; uy: number; step: number; w: number; h: number; of: Int16Array; /** Pieces that are really open ground: a yard inside the outline */ yard: boolean[] }
export interface Roof { shape: Shape; planes: Plane[]; pieces?: Pieces }
export interface Samples { x: number[]; y: number[]; z: number[] }

export const on = (p: Plane, x: number, y: number) => p[0] * x + p[1] * y + p[2];
/** The piece over a point, the nearest one for points outside. */
export const pieceAt = (q: Pieces, x: number, y: number) => { const s = x * q.ux + y * q.uy, t = -x * q.uy + y * q.ux, i = Math.max(0, Math.min(q.w - 1, Math.floor((s - q.x0) / q.step))), j = Math.max(0, Math.min(q.h - 1, Math.floor((t - q.y0) / q.step))); return Math.max(0, q.of[j * q.w + i]); };
export function roofAt(r: Roof, x: number, y: number): number {
  if (r.pieces) return on(r.planes[pieceAt(r.pieces, x, y)], x, y);
  let z = 1e9; for (const p of r.planes) z = Math.min(z, on(p, x, y)); return z;
}
/** Main direction of an outline: long walls count most, and a wall and its neighbour at a right angle agree. */
export function heading(ring: P2[]): number { let s = 0, c = 0; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), a = Math.atan2(q[1] - p[1], q[0] - p[0]) * 4; s += L * L * Math.sin(a); c += L * L * Math.cos(a); }); return Math.atan2(s, c) / 4; }
export interface Box { cx: number; cy: number; ux: number; uy: number; /** Half length along the direction, and half width across it */ U: number; V: number }
/** Box around the outline in its main direction, the long side first. */
export function boxOf(ring: P2[], a = heading(ring)): Box {
  let ux = Math.cos(a), uy = Math.sin(a), s0 = 1e9, s1 = -1e9, t0 = 1e9, t1 = -1e9; for (const [x, y] of ring) { const s = x * ux + y * uy, t = -x * uy + y * ux; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
  const s = (s0 + s1) / 2, t = (t0 + t1) / 2, cx = s * ux - t * uy, cy = s * uy + t * ux; let U = (s1 - s0) / 2, V = (t1 - t0) / 2; if (V > U) { [U, V] = [V, U]; [ux, uy] = [-uy, ux]; } return { cx, cy, ux, uy, U, V };
}
/** Fit z = c0 + c1 a + c2 b with far-off points losing their say, since a chimney or a branch should not tilt a roof. Without `b` it fits the first two. Null when the points do not settle it. */
function firm(a: Float64Array, b: Float64Array | null, z: Float64Array): [number, number, number] | null {
  const n = z.length; let p = 0, q = 0, r = 0; for (let k = 0; k < 3; k++) {
    let S = 0, A = 0, B = 0, Z = 0, AA = 0, AB = 0, BB = 0, AZ = 0, BZ = 0; for (let i = 0; i < n; i++) { const x = a[i], y = b ? b[i] : 0, v = z[i], w = k ? 1 / Math.max(0.25, Math.abs(p + q * x + r * y - v)) : 1; S += w; A += w * x; B += w * y; Z += w * v; AA += w * x * x; AB += w * x * y; BB += w * y * y; AZ += w * x * v; BZ += w * y * v; }
    const aa = AA - (A * A) / S, ab = AB - (A * B) / S, bb = BB - (B * B) / S, az = AZ - (A * Z) / S, bz = BZ - (B * Z) / S; if (b) { const D = aa * bb - ab * ab; if (D < 1e-6 * S * S) return null; q = (az * bb - bz * ab) / D; r = (aa * bz - ab * az) / D; } else { if (aa < 1e-6 * S) return null; q = az / aa; } p = (Z - q * A - r * B) / S;
  } return [p, q, r];
}
const middle = (v: ArrayLike<number>) => { const a = Float64Array.from(v).sort(); return a[a.length >> 1]; };

/** Best plain roof for the samples, how far off it is on average in metres, and the share of the roof it misses by a storey: a tower, a lower wing. */
export function fitRoof(s: Samples, b: Box): { roof: Roof; off: number; missed: number } {
  const n = s.x.length, M = Math.min(n, 180), u = new Float64Array(M), v = new Float64Array(M), z = new Float64Array(M), t1 = new Float64Array(M), t2 = new Float64Array(M); for (let j = 0; j < M; j++) { const i = Math.floor((j * n) / M), x = s.x[i] - b.cx, y = s.y[i] - b.cy; u[j] = x * b.ux + y * b.uy; v[j] = -x * b.uy + y * b.ux; z[j] = s.z[i]; }
  /** z = c + p u + q v in box axes, written in map axes */
  const plane = (c: number, p: number, q: number): Plane => { const a = p * b.ux - q * b.uy, d = p * b.uy + q * b.ux; return [a, d, c - a * b.cx - d * b.cy]; };
  let best: { shape: Shape; parts: [number, number, number][]; off: number; score: number } | null = null;
  const test = (shape: Shape, parts: [number, number, number][], cost: number) => { let t = 0; const P = parts.length; for (let i = 0; i < M; i++) { let m = 1e9; for (let k = 0; k < P; k++) { const l = parts[k], w = l[0] + l[1] * u[i] + l[2] * v[i]; if (w < m) m = w; } const d = Math.abs(m - z[i]); t += d < 3 ? d : 3; } const off = t / z.length, score = off + cost; if (!best || score < best.score) best = { shape, parts, off, score }; return off; };
  test('flat', [[middle(z), 0, 0]], 0); const { U, V } = b;
  { const c = firm(u, v, z); if (c) { const g = Math.hypot(c[1], c[2]); if (g > 0.05 && g < 0.9) test('shed', [[c[0], c[1], c[2]]], 0.06); } }
  for (const [A, B, al, ac, turned] of [[U, V, u, v, false], [V, U, v, u, true]] as const) { // ridge along the length, then across it
    const to = (c: number, along: number, across: number): [number, number, number] => (turned ? [c, across, along] : [c, along, across]), dear = turned ? 0.05 : 0; let g: { zr: number; s1: number; s2: number; o: number; off: number } | null = null;
    for (const k of [0, -0.12, 0.12, -0.25, 0.25]) { const o = k * B, c = (() => { for (let i = 0; i < M; i++) { t1[i] = -Math.max(0, ac[i] - o); t2[i] = -Math.max(0, o - ac[i]); } return firm(t1, t2, z); })(); if (!c || c[1] < 0.08 || c[2] < 0.08 || c[1] > 2.4 || c[2] > 2.4) continue; const off = test('gable', [to(c[0] + c[1] * o, 0, -c[1]), to(c[0] - c[2] * o, 0, c[2])], 0.05 + dear + Math.abs(k) * 0.1); if (!g || off < g.off) g = { zr: c[0], s1: c[1], s2: c[2], o, off }; }
    if (g) for (const d of [0.35, 0.7, 1, 1.4]) { const run = Math.min(A, d * B), fall = (Math.min(g.s1, g.s2) * B) / run, sides = [to(g.zr + g.s1 * g.o, 0, -g.s1), to(g.zr - g.s2 * g.o, 0, g.s2)], e1 = to(g.zr + fall * (A - run), -fall, 0), e2 = to(g.zr + fall * (A - run), fall, 0); test('hip', [...sides, e1, e2], 0.07 + dear); test('hip', [...sides, e1], 0.09 + dear); test('hip', [...sides, e2], 0.09 + dear); }
  }
  // steep sides below a flat or gentle top
  for (const D of [1.2, 2.2, 3.4, 5]) if (D < V * 0.8) for (const ends of [true, false]) { for (let i = 0; i < M; i++) t1[i] = Math.min(D, V - Math.abs(v[i]), ends ? U - Math.abs(u[i]) : 1e9); const c = firm(t1, null, z); if (!c || c[1] < 0.25 || c[1] > 5) continue; const [e, k] = c, l: [number, number, number][] = [[e + k * V, 0, -k], [e + k * V, 0, k], [e + k * D, 0, 0]]; if (ends) l.push([e + k * U, -k, 0], [e + k * U, k, 0]); test('mansard', l, 0.08); }
  const r = best! as { shape: Shape; parts: [number, number, number][]; off: number }, roof: Roof = { shape: r.shape, planes: r.parts.map(([c, p, q]) => plane(c, p, q)) }; let miss = 0; for (let i = 0; i < n; i++) if (Math.abs(roofAt(roof, s.x[i], s.y[i]) - s.z[i]) > 2.4) miss++; return { roof, off: r.off, missed: n ? miss / n : 0 };
}

/**
 * For churches, stepped blocks and anything with wings: grow flat pieces out of the smoothest spots,
 * the way one would peel a paper model. `z` holds heights on a grid turned by `ux`, `uy`, NaN where there is nothing to go by.
 */
export function peel(x0: number, y0: number, ux: number, uy: number, step: number, w: number, h: number, z: Float32Array): Roof | null {
  const N = w * h, of = new Int16Array(N).fill(-1), planes: Plane[] = [], S = (c: number) => x0 + ((c % w) + 0.5) * step, T = (c: number) => y0 + (Math.floor(c / w) + 0.5) * step, X = (c: number) => S(c) * ux - T(c) * uy, Y = (c: number) => S(c) * uy + T(c) * ux, near = [1, -1, w, -w], side = (c: number, d: number) => { const e = c + d; return e < 0 || e >= N || (d === 1 && e % w === 0) || (d === -1 && c % w === 0) ? -1 : e; };
  const local = new Array<Plane | null>(N).fill(null), rough = new Float32Array(N).fill(1e9), order: number[] = [];
  // sums for a running plane fit, about the middle of the building to keep the numbers small
  const mid0 = Math.floor(h / 2) * w + Math.floor(w / 2), mx = X(mid0), my = Y(mid0); class Sum { n = 0; x = 0; y = 0; z = 0; xx = 0; xy = 0; yy = 0; xz = 0; yz = 0; add(c: number) { const x = X(c) - mx, y = Y(c) - my, q = z[c]; this.n++; this.x += x; this.y += y; this.z += q; this.xx += x * x; this.xy += x * y; this.yy += y * y; this.xz += x * q; this.yz += y * q; } plane(): Plane { const { n } = this, a = this.xx - (this.x * this.x) / n, b = this.xy - (this.x * this.y) / n, d = this.yy - (this.y * this.y) / n, e = this.xz - (this.x * this.z) / n, f = this.yz - (this.y * this.z) / n, D = a * d - b * b; let p = 0, q = 0; if (D > 1e-6 * n * n) { p = (e * d - f * b) / D; q = (a * f - b * e) / D; } return [p, q, this.z / n - p * (this.x / n + mx) - q * (this.y / n + my)]; } }
  for (let c = 0; c < N; c++) {
    const v = z[c]; if (v !== v) continue; const i = c % w, j = (c / w) | 0, a0 = Math.max(0, i - 2), a1 = Math.min(w - 1, i + 2), b0 = Math.max(0, j - 2), b1 = Math.min(h - 1, j + 2), lim = 1.6 * step + 0.4; let n = 0, sx = 0, sy = 0, sz = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const q = z[b * w + a] - v; if (!(q < lim && q > -lim)) continue; const x = (a - i) * step, y = (b - j) * step; n++; sx += x; sy += y; sz += q; xx += x * x; xy += x * y; yy += y * y; xz += x * q; yz += y * q; } if (n < 6) continue;
    const A = xx - (sx * sx) / n, B = xy - (sx * sy) / n, D = yy - (sy * sy) / n, E = xz - (sx * sz) / n, F = yz - (sy * sz) / n, det = A * D - B * B; if (det < 1e-6) continue; const p = (E * D - F * B) / det, q = (A * F - B * E) / det, m = (sz - p * sx - q * sy) / n; let r = 0; for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const o = z[b * w + a] - v; if (o < lim && o > -lim) r += Math.abs(m + p * (a - i) * step + q * (b - j) * step - o); }
    const a = p * ux - q * uy, d = p * uy + q * ux; local[c] = [a, d, v + m - a * X(c) - d * Y(c)]; rough[c] = r / n + (25 - n) * 0.012; order.push(c);
  }
  order.sort((a, b) => rough[a] - rough[b]); const least = Math.max(6, 10 / (step * step));
  for (const seed of order) { if (of[seed] >= 0 || rough[seed] > 0.6) continue; const id = planes.length, s = new Sum(); let p = local[seed]!, next = 8, q = [seed]; of[seed] = id; s.add(seed); const got = [seed];
    while (q.length) { const r: number[] = []; for (const c of q) for (const d of near) { const e = side(c, d); if (e < 0 || of[e] >= 0 || !(z[e] === z[e])) continue; if (Math.abs(on(p, X(e), Y(e)) - z[e]) > 0.38) continue; const m = local[e]; if (m && Math.hypot(m[0] - p[0], m[1] - p[1]) > 0.5) continue; of[e] = id; s.add(e); got.push(e); r.push(e); if (s.n >= next && s.n > 5) { p = s.plane(); next = Math.ceil(s.n * 1.5); } } q = r; }
    p = s.plane(); if (got.length < least || Math.hypot(p[0], p[1]) > 2.6) { for (const c of got) of[c] = -1; continue; } planes.push(p); }
  // what is left and clearly stands out, such as a tower, becomes a flat piece of its own; the rest joins a neighbour
  if (!planes.length) { const v: number[] = []; for (const q of z) if (q === q) v.push(q); if (!v.length) return null; planes.push([0, 0, middle(v)]); for (let c = 0; c < N; c++) if (z[c] === z[c]) of[c] = 0; }
  const seen = new Uint8Array(N); for (let c = 0; c < N; c++) { if (of[c] >= 0 || seen[c] || !(z[c] === z[c])) continue; const l = [c]; seen[c] = 1; for (let q = 0; q < l.length; q++) for (const d of near) { const e = side(l[q], d); if (e >= 0 && !seen[e] && of[e] < 0 && z[e] === z[e] && Math.abs(z[e] - z[c]) < 2.5) { seen[e] = 1; l.push(e); } } const m = middle(l.map((e) => z[e])); let gap = 1e9; for (const e of l) for (const d of near) { const f = side(e, d); if (f >= 0 && of[f] >= 0) gap = Math.min(gap, Math.abs(on(planes[of[f]], X(e), Y(e)) - m)); } if (l.length * step * step >= 5 && gap > 1.5 && gap < 1e9) { for (const e of l) of[e] = planes.length; planes.push([0, 0, m]); } }
  let edge: number[] = []; for (let c = 0; c < N; c++) if (of[c] >= 0) edge.push(c); while (edge.length) { const r: number[] = []; const pick = new Map<number, number>(); for (const c of edge) for (const d of near) { const e = side(c, d); if (e < 0 || of[e] >= 0) continue; const known = z[e] === z[e], a = pick.get(e); if (a === undefined || (known && Math.abs(on(planes[of[c]], X(e), Y(e)) - z[e]) < Math.abs(on(planes[a], X(e), Y(e)) - z[e]))) pick.set(e, of[c]); } for (const [e, k] of pick) { of[e] = k; r.push(e); } edge = r; }
  // even out the borders: a cell may change sides where that fits its height about as well and most neighbours agree
  const ls = new Int16Array(9), vs = new Float32Array(9); for (let k = 0; k < 5; k++) { let moved = 0; for (let c = 0; c < N; c++) {
    const i = c % w, j = (c / w) | 0, own = of[c]; let n = 1; ls[0] = own; vs[0] = 0; for (let b = j > 0 ? j - 1 : 0; b <= j + 1 && b < h; b++) for (let a = i > 0 ? i - 1 : 0; a <= i + 1 && a < w; a++) { const e = b * w + a; if (e === c) continue; const l = of[e], v = a === i || b === j ? 1 : 0.6; let q = 0; while (q < n && ls[q] !== l) q++; if (q === n) { ls[n] = l; vs[n++] = 0; } vs[q] += v; } if (n === 1) continue;
    const known = z[c] === z[c], x = X(c), y = Y(c); let best = own, low = 1e9; for (let q = 0; q < n; q++) { const cost = (known ? Math.min(2.2, Math.abs(on(planes[ls[q]], x, y) - z[c])) : 0) - 0.3 * vs[q] - (q ? 0 : 0.02); if (cost < low) { low = cost; best = ls[q]; } } if (best !== own) { of[c] = best; moved++; } } if (moved < N * 0.002) break; }
  return { shape: 'pieces', planes, pieces: { x0, y0, ux, uy, step, w, h, of, yard: planes.map(() => false) } };
}
