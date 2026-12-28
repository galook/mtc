/** Finds single trees and bushes in a map of heights above ground. No graphics, so it runs in tests. */
export interface Crown { x: number; y: number; /** Height and crown radius in metres */ h: number; r: number }
/** Square of cells around the origin, `n` a side, rows from north to south. */
export interface Grid { n: number; half: number }

/** The widest a crown of this height gets, and the usual one where a closed canopy hides the edges. */
export const widest = (h: number) => (h < 4 ? 0.6 + h * 0.45 : Math.min(9, 1.6 + h * 0.3)), usual = (h: number) => (h < 4 ? 0.45 + h * 0.3 : 1.3 + h * 0.13);
/** How wide a conifer is drawn, as a share of one standing free: trees in a wood have no room for wide boughs. tools/blender/film.py does the same. */
export const slim = (h: number, r: number) => Math.min(1, Math.max(0.6, r / usual(h)));
/** How far around a treetop no higher one may be. This and the two below were fitted to Brno's tree register and hold for Paris; tools/score.ts measures them. */
const reach = (h: number) => 1 + 0.1 * h, EVEN = 2, /** Share of the usual radius below which a crown is only a sliver */ THIN = 0.6;

/** Fill rings into a grid, holes left out. */
export function fillRings(g: Grid, out: Uint8Array | Int32Array, rings: [number, number][][], value: number) {
  const { n, half } = g, s = (2 * half) / n; let y0 = 1e9, y1 = -1e9; for (const r of rings) for (const p of r) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  for (let j = Math.max(0, Math.floor((half - y1) / s)); j <= Math.min(n - 1, Math.ceil((half - y0) / s)); j++) {
    const y = half - (j + 0.5) * s, cut: number[] = []; for (const r of rings) for (let i = 0, k = r.length - 1; i < r.length; k = i++) { const a = r[i], b = r[k]; if (a[1] > y !== b[1] > y) cut.push(((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]); }
    cut.sort((a, b) => a - b); for (let q = 0; q + 1 < cut.length; q += 2) for (let i = Math.max(0, Math.ceil((cut[q] + half) / s - 0.5)); i <= Math.min(n - 1, Math.floor((cut[q + 1] + half) / s - 0.5)); i++) out[j * n + i] = value;
  }
}
/** Grow the marked cells by `r` metres. */
export function grow(g: Grid, m: Uint8Array, r: number): Uint8Array {
  const { n, half } = g, R = Math.round((r * n) / (2 * half)), pass = (a: Uint8Array, step: number, line: number) => { const o = new Uint8Array(n * n); for (let k = 0; k < n; k++) { let last = -1e9; for (let i = 0; i < n; i++) { if (a[k * line + i * step]) last = i; if (i - last <= R) o[k * line + i * step] = 1; } last = 1e9; for (let i = n - 1; i >= 0; i--) { if (a[k * line + i * step]) last = i; if (last - i <= R) o[k * line + i * step] = 1; } } return o; }; return pass(pass(m, 1, n), n, 1);
}

/** Cell of the top, its height, and the sum and number of the cells below it. */
interface Top { i: number; j: number; h: number; sx: number; sy: number; c: number }
/**
 * Treetops first: a cell no higher one stands near. Then every other cell joins the crown it slopes
 * up to, highest cells first, the way water would run off. What stays free is a canopy too smooth
 * to show tops, and is filled with trees of the usual size.
 */
export const findCrowns = (g: Grid, height: Float32Array, ok: Uint8Array, least?: number) => finish(findingCrowns(g, height, ok, least));
/** The result of work that comes in pieces, all in one go. */
export function finish<T>(work: Generator<number, T>): T { for (;;) { const r = work.next(); if (r.done) return r.value; } }
/** The same in pieces, because a big wood takes seconds: after each it says how much is done, from 0 to 1. */
export function* findingCrowns(g: Grid, height: Float32Array, ok: Uint8Array, least = 1.2): Generator<number, Crown[]> {
  const { n, half } = g, s = (2 * half) / n, raw = height, X = (i: number) => -half + (i + 0.5) * s, Y = (j: number) => half - (j + 0.5) * s;
  let h = height; for (let p = 0; p < EVEN; p++) { const o = new Float32Array(n * n); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; if (!ok[k] || raw[k] < least) continue; let a = 0, w = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const q = k + v * n + u, c = ok[q] ? (u ? 1 : 2) * (v ? 1 : 2) : 0; a += c * h[q]; w += c; } o[k] = a / w; } h = o; }
  const bins = Array.from({ length: 512 }, () => [] as number[]); for (let k = 0; k < h.length; k++) if (h[k] >= least) bins[Math.min(511, Math.floor(h[k] * 8))].push(k);
  const mine = new Int32Array(n * n).fill(-1), tops: Top[] = [], start = (k: number) => { const i = k % n, j = (k / n) | 0; let z = h[k]; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if (ok[k + v * n + u]) z = Math.max(z, raw[k + v * n + u]); mine[k] = tops.length; tops.push({ i, j, h: Math.min(z, h[k] * 1.25), sx: i, sy: j, c: 1 }); };
  const top = (k: number) => { const z = h[k], i = k % n, j = (k / n) | 0, R = Math.ceil(reach(z) / s), R2 = (reach(z) / s) ** 2; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) { if (u * u + v * v > R2 || i + u < 0 || j + v < 0 || i + u >= n || j + v >= n) continue; const q = k + v * n + u; if (h[q] > z || (h[q] === z && q < k)) return false; } return true; };
  const free: number[] = [], all = bins.reduce((a, b) => a + b.length, 0); let did = 0;
  for (let b = 511; b >= 0; b--) for (const k of bins[b].sort((p, q) => h[q] - h[p] || p - q)) {
    if (!(++did & 8191)) yield did / all;
    if (top(k)) { start(k); continue; } const i = k % n, j = (k / n) | 0; let best = -1, near = 1e9;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const m = mine[k + v * n + u]; if (m < 0) continue; const t = tops[m], d = Math.hypot(i - t.i, j - t.j) * s; if (d < near && d <= widest(t.h) && h[k] > t.h * 0.25) { near = d; best = m; } }
    if (best < 0) { // a shoulder: lower than a top close by, though nothing between them is taken yet
      const R = Math.ceil(reach(h[k]) / s) + 1; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) { if (i + u < 0 || j + v < 0 || i + u >= n || j + v >= n) continue; const m = mine[k + v * n + u]; if (m < 0) continue; const t = tops[m], d = Math.hypot(u, v) * s; if (d < near && Math.hypot(i - t.i, j - t.j) * s <= widest(t.h) && h[k] > t.h * 0.25) { near = d; best = m; } }
    }
    if (best < 0) free.push(k); else { mine[k] = best; const t = tops[best]; t.sx += i; t.sy += j; t.c++; }
  }
  for (const k of free) { if (mine[k] >= 0) continue; const i = k % n, j = (k / n) | 0, r = usual(h[k]), R = Math.ceil(r / s); start(k); const t = tops[tops.length - 1]; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) { if ((u * u + v * v) * s * s > r * r || i + u < 0 || j + v < 0 || i + u >= n || j + v >= n) continue; const q = k + v * n + u; if (mine[q] < 0 && h[q] >= least) { mine[q] = tops.length - 1; t.sx += i + u; t.sy += j + v; t.c++; } } }
  // slivers are bits of the crowns they touch; one standing alone is a mast or the edge of something, not a tree
  const thin = (t: Top) => t.c * s * s < Math.PI * (THIN * usual(t.h)) ** 2, touch = new Map<number, Map<number, number>>(), meet = (a: number, b: number) => { if (a < 0 || b < 0 || a === b) return; for (const [p, q] of [[a, b], [b, a]]) if (thin(tops[p])) { const m = touch.get(p) ?? touch.set(p, new Map()).get(p)!; m.set(q, (m.get(q) ?? 0) + 1); } };
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const k = j * n + i; meet(mine[k], mine[k + 1]); meet(mine[k], mine[k + n]); }
  const into = tops.map((_, i) => i), root = (i: number): number => { while (into[i] !== i) i = into[i] = into[into[i]]; return i; };
  for (const [i, m] of [...touch].sort((p, q) => tops[p[0]].c - tops[q[0]].c)) { const a = root(i); if (!thin(tops[a])) continue; let best = -1, w = 0; for (const [q, c] of m) { const b = root(q); if (b !== a && c > w) { w = c; best = b; } } if (best < 0) continue; const [big, small] = tops[best].c >= tops[a].c ? [best, a] : [a, best]; into[small] = big; const t = tops[big], o = tops[small]; t.sx += o.sx; t.sy += o.sy; t.c += o.c; t.h = Math.max(t.h, o.c > t.c * 0.2 ? o.h : 0); }
  const out: Crown[] = []; tops.forEach((t, i) => { if (into[i] !== i || thin(t)) return; out.push({ x: (X(t.i) + X(t.sx / t.c)) / 2, y: (Y(t.j) + Y(t.sy / t.c)) / 2, h: t.h, r: Math.min(widest(t.h), Math.max(0.4, Math.sqrt((t.c * s * s) / Math.PI))) }); }); return out;
}
