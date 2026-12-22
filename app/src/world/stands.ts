/** How many trees a wood really has. A height survey shows the tallest crowns and hides the rest. No graphics, so it runs in tests. */
import { grow, type Crown, type Grid } from './crowns';

/** Real woods hold fewer trees than the full stands the tables describe: gaps, storms, rock. */
const FULL = 0.6, MOST = 3000;
/**
 * Trees on a hectare of closed forest whose tallest reach `top` metres. One curve through the spruce, beech, pine and oak
 * yield tables of the NW-FVA (Albert and others, 2021), which count every tree over half as tall as the tallest.
 */
export const density = (top: number) => FULL * Math.min(MOST, 512000 * Math.pow(Math.max(top, 1), -2.11));
/** Radius of the ground each of them has to itself [m] */
export const room = (top: number) => Math.sqrt(1e4 / (Math.PI * density(top)));
/** Above this no tree grows, in metres above the sea: 2200 in the Alps, 900 in the middle of Norway. */
export const treeline = (lat: number) => Math.min(3800, 2200 - 85 * (Math.abs(lat) - 46));

/** A wood as forest inventories define it: at least 20 m wide and half a hectare large. A road through it does not end it, a street row is none. */
const BRIDGE = 4, WIDE = 10, AREA = 5000;
export function woodland(g: Grid, canopy: Uint8Array): Uint8Array {
  // read at two cells a time: an outline to the metre is enough, and four times quicker
  const m = Math.ceil(g.n / 2), G: Grid = { n: m, half: (g.half * 2 * m) / g.n }, s = (2 * G.half) / m, rough = new Uint8Array(m * m); for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) if (canopy[j * g.n + i]) rough[(j >> 1) * m + (i >> 1)] = 1;
  const not = (a: Uint8Array) => { const o = new Uint8Array(a.length); for (let k = 0; k < o.length; k++) o[k] = a[k] ? 0 : 1; return o; }, shrink = (a: Uint8Array, r: number) => not(grow(G, not(a), r)), shut = shrink(grow(G, rough, BRIDGE), BRIDGE), wide = grow(G, shrink(shut, WIDE), WIDE); for (let k = 0; k < wide.length; k++) if (!shut[k]) wide[k] = 0;
  const seen = new Uint8Array(m * m), list = new Int32Array(m * m); for (let k = 0; k < wide.length; k++) {
    if (!wide[k] || seen[k]) continue; let end = 1; list[0] = k; seen[k] = 1; const go = (d: number) => { if (d >= 0 && d < wide.length && wide[d] && !seen[d]) { seen[d] = 1; list[end++] = d; } };
    for (let q = 0; q < end; q++) { const c = list[q], i = c % m; if (i) go(c - 1); if (i < m - 1) go(c + 1); go(c - m); go(c + m); } if (end * s * s < AREA) for (let q = 0; q < end; q++) wide[list[q]] = 0;
  }
  const out = new Uint8Array(g.n * g.n); for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) out[j * g.n + i] = wide[(j >> 1) * m + (i >> 1)]; return out;
}

/** Height of the tallest trees around a point: the mean of the highest spot in each 10 m square, which is how foresters measure it. */
export function tops(g: Grid, height: Float32Array, wood: Uint8Array): (x: number, y: number) => number {
  const { n, half } = g, B = 10, m = Math.ceil((2 * half) / B), s = (2 * half) / n, high = new Float32Array(m * m), out = new Float32Array(m * m); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (wood[j * n + i]) { const q = Math.min(m - 1, Math.floor((j * s) / B)) * m + Math.min(m - 1, Math.floor((i * s) / B)); high[q] = Math.max(high[q], height[j * n + i]); }
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let t = 0, c = 0; for (let v = Math.max(0, j - 1); v <= Math.min(m - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(m - 1, i + 1); u++) if (high[v * m + u] > 0) { t += high[v * m + u]; c++; } out[j * m + i] = c ? t / c : 0; }
  return (x, y) => out[Math.max(0, Math.min(m - 1, Math.floor((half - y) / B))) * m + Math.max(0, Math.min(m - 1, Math.floor((x + half) / B)))];
}

/** How close two of them may stand, as a share of the usual distance. */
const CLOSE = 0.62;
/**
 * The trees between the treetops the survey shows. Every 10 m square gets as many as the height of the wood there calls
 * for, less those already found; their own height comes from the survey at that spot. `ok` marks the leaves, `may` says
 * whether a trunk can stand there.
 */
export function fillWood(g: Grid, height: Float32Array, ok: Uint8Array, wood: Uint8Array, top: (x: number, y: number) => number, have: { x: number; y: number }[], may: (x: number, y: number) => boolean, R: () => number): Crown[] {
  const { n, half } = g, s = (2 * half) / n, B = 10, m = Math.ceil((2 * half) / B), head = new Int32Array(m * m).fill(-1), next: number[] = [], px: number[] = [], py: number[] = [], box = (v: number) => Math.max(0, Math.min(m - 1, Math.floor((v + half) / B)));
  const want = new Float32Array(m * m), put = (x: number, y: number) => { const q = box(y) * m + box(x); next.push(head[q]); head[q] = px.length; px.push(x); py.push(y); want[q]--; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (wood[j * n + i] && ok[j * n + i]) want[box(half - (j + 0.5) * s) * m + box(-half + (i + 0.5) * s)] += (s * s) / 1e4;
  for (let v = 0; v < m; v++) for (let u = 0; u < m; u++) if (want[v * m + u]) want[v * m + u] = want[v * m + u] * density(top(-half + (u + 0.5) * B, -half + (v + 0.5) * B)) + R(); for (const p of have) put(p.x, p.y);
  const step = Math.max(1, Math.round(1 / s)), spots: number[] = []; for (let j = step; j < n - step; j += step) for (let i = step; i < n - step; i += step) { const k = j * n + i; if (wood[k] && ok[k]) spots.push(k); }
  for (let i = spots.length - 1; i > 0; i--) { const q = Math.floor(R() * (i + 1)), t = spots[i]; spots[i] = spots[q]; spots[q] = t; }
  const out: Crown[] = []; for (const k of spots) {
    const i = k % n, j = (k / n) | 0, x = -half + (i + R() * step) * s, y = half - (j + R() * step) * s, u0 = box(x), v0 = box(y); if (want[v0 * m + u0] < 1) continue;
    const z = top(x, y), h = height[k]; if (h < z * 0.5 || h < 3) continue; // lower growth is not counted by the tables either
    // the edge of a crown is no place for a trunk
    if (!ok[k - step] || !ok[k + step] || !ok[k - step * n] || !ok[k + step * n]) continue;
    const D = (CLOSE * CLOSE * 1e4) / density(z); let free = true;
    for (let v = Math.max(0, v0 - 1); free && v <= Math.min(m - 1, v0 + 1); v++) for (let u = Math.max(0, u0 - 1); free && u <= Math.min(m - 1, u0 + 1); u++) for (let q = head[v * m + u]; q >= 0; q = next[q]) if ((px[q] - x) ** 2 + (py[q] - y) ** 2 < D) { free = false; break; }
    if (!free || !may(x, y)) continue; put(x, y); out.push({ x, y, h, r: room(z) * (0.85 + 0.35 * R()) });
  } return out;
}
