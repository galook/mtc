import * as THREE from 'three/webgpu';
import type { Ground } from '../world/ground';
import type { RoadPath } from '../world/road';

type H = (x: number, y: number) => number;
function geom(pos: number[] | Float32Array, nor: number[] | Float32Array, uv: number[] | Float32Array, idx: number[] | Uint32Array): THREE.BufferGeometry { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos instanceof Float32Array ? pos : new Float32Array(pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor instanceof Float32Array ? nor : new Float32Array(nor), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv instanceof Float32Array ? uv : new Float32Array(uv), 2)); g.setIndex(new THREE.BufferAttribute(idx instanceof Uint32Array ? idx : new Uint32Array(idx), 1)); return g; }

/**
 * Terrain near the bend. Cells beside the road are split four by four so the verge follows the
 * paving; where a split cell meets a plain one its edge points are put on the straight line
 * between the corners, which keeps the mesh watertight.
 */
export function nearTerrain(gr: Ground, mat: THREE.Material, corner: number, half: number, /** Where something is laid on the ground */ laid: (x: number, y: number) => boolean = () => false): THREE.Group {
  const S = 1.5, n = Math.round((2 * half) / S), CH = 70, M = 4, out = new THREE.Group(), ix = gr.main, road = gr.road;
  const fine = (a: number, b: number) => { if (a < 0 || b < 0 || a >= n || b >= n) return false; const q = b * ix.n + a; if (ix.road[q] < 0 || Math.abs(ix.at[q] - corner) >= 260) return false; const sd = gr.sides, m = sd.road[q]; /* side roads bend up or down to meet the main one, so the ground under them there is cut finely too */ return ix.dist[q] < road.hw[ix.at[q]] + 3.6 || (m >= 0 && sd.dist[q] < sd.roads[m].hw[sd.at[q]] + 2.2); };
  const level = (x: number, y: number, f: boolean) => { const e = f ? gr.edge(x, y) : null; return gr.height(x, y, f ? 0.07 : 0.3) - (e && e.e > -0.1 && e.e < VERGE - 0.35 ? 0.06 : 0) - (laid(x, y) ? (f ? 0.07 : 0.14) : 0) - (gr.sideEdge(x, y) < -0.5 ? 0.2 : 0); }, /* the verge strip lies on top here; under the middle of a side road there is room for the steps where two of them overlap */ nrm = (x: number, y: number, o: number[]) => { const e = 0.6, h: H = (p, q) => gr.height(p, q); const u = (h(x - e, y) - h(x + e, y)) / (2 * e), v = (h(x, y - e) - h(x, y + e)) / (2 * e), l = 1 / Math.hypot(u, v, 1); o.push(u * l, v * l, l); };
  for (let cb = 0; cb < n; cb += CH) for (let ca = 0; ca < n; ca += CH) {
    const w = Math.min(CH, n - ca), h = Math.min(CH, n - cb), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], grid = new Int32Array((w + 1) * (h + 1)).fill(-1);
    const put = (x: number, y: number, z: number) => { pos.push(x, y, z); nrm(x, y, nor); uv.push(x / (2 * half) + 0.5, y / (2 * half) + 0.5); return pos.length / 3 - 1; };
    const X = (a: number) => -half + a * S, corner4 = (a: number, b: number) => level(X(a), X(b), false);
    const vert = (a: number, b: number) => { const k = (b - cb) * (w + 1) + a - ca; if (grid[k] < 0) grid[k] = put(X(a), X(b), corner4(a, b)); return grid[k]; };
    for (let b = cb; b < cb + h; b++) for (let a = ca; a < ca + w; a++) {
      if (!fine(a, b)) { const p = vert(a, b), q = vert(a + 1, b), r = vert(a + 1, b + 1), s = vert(a, b + 1); idx.push(p, q, r, p, r, s); continue; }
      const L = !fine(a - 1, b), R = !fine(a + 1, b), B = !fine(a, b - 1), T = !fine(a, b + 1), base = pos.length / 3, c00 = corner4(a, b), c10 = corner4(a + 1, b), c01 = corner4(a, b + 1), c11 = corner4(a + 1, b + 1);
      // a corner shared with any plain cell has to use the plain height
      const plain = (i: number, j: number) => { const ia = a + i, jb = b + j; return !(fine(ia - 1, jb - 1) && fine(ia, jb - 1) && fine(ia - 1, jb) && fine(ia, jb)); };
      for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { const u = i / M, v = j / M, x = X(a) + u * S, y = X(b) + v * S; let z; if ((i === 0 && L)) z = c00 + (c01 - c00) * v; else if (i === M && R) z = c10 + (c11 - c10) * v; else if (j === 0 && B) z = c00 + (c10 - c00) * u; else if (j === M && T) z = c01 + (c11 - c01) * u; else if ((i === 0 || i === M) && (j === 0 || j === M) && plain(i / M, j / M)) z = corner4(a + i / M, b + j / M); else z = level(x, y, true); put(x, y, z); }
      for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const p = base + j * (M + 1) + i; idx.push(p, p + 1, p + M + 2, p, p + M + 2, p + M + 1); }
    }
    skirt(pos, nor, uv, idx, grid, w, h, ca === 0, ca + w === n, cb === 0, cb + h === n);
    const m = new THREE.Mesh(geom(pos, nor, uv, idx), mat); m.castShadow = m.receiveShadow = true; out.add(m);
  }
  return out;
}
function skirt(pos: number[], nor: number[], uv: number[], idx: number[], grid: Int32Array, w: number, h: number, l: boolean, r: boolean, b: boolean, t: boolean) {
  const run = (ids: number[]) => { let prev = -1, pd = -1; for (const v of ids) { if (v < 0) { prev = -1; continue; } pos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2] - 18); nor.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); uv.push(uv[v * 2], uv[v * 2 + 1]); const d = pos.length / 3 - 1; if (prev >= 0) idx.push(prev, pd, d, prev, d, v, prev, d, pd, prev, v, d); prev = v; pd = d; } };
  if (l) run(Array.from({ length: h + 1 }, (_, j) => grid[j * (w + 1)])); if (r) run(Array.from({ length: h + 1 }, (_, j) => grid[j * (w + 1) + w])); if (b) run(Array.from({ length: w + 1 }, (_, i) => grid[i])); if (t) run(Array.from({ length: w + 1 }, (_, i) => grid[h * (w + 1) + i]));
}

/** Reach of the finely cut strip beside the paving */
const VERGE = 2.2;
/** Ground right beside the road, cut along the road's own edge so that the edge runs smooth. Uses the terrain's material. */
export function verge(gr: Ground, mat: THREE.Material, corner: number, half: number, laid: (x: number, y: number) => boolean = () => false): THREE.Group {
  const r = gr.road, out = new THREE.Group(), at = [-0.12, 0.02, 0.12, 0.3, 0.6, 1, 1.5, VERGE - 0.3, VERGE], W = at.length, i0 = Math.max(1, corner - 250), i1 = Math.min(r.n - 2, corner + 250), SEG = 60;
  for (const sd of [1, -1]) for (let s0 = i0; s0 < i1; s0 += SEG) {
    const n = Math.min(i1, s0 + SEG) - s0, rows = n * 2 + 1, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []; if (n < 1) continue;
    for (let k = 0; k < rows; k++) { const t = s0 + k / 2, i = Math.min(r.n - 2, Math.floor(t)), f = t - i, h = r.hdg[i] + (r.hdg[i + 1] - r.hdg[i]) * f, w = r.hw[i] + (r.hw[i + 1] - r.hw[i]) * f, cx = r.x[i] + (r.x[i + 1] - r.x[i]) * f, cy = r.y[i] + (r.y[i + 1] - r.y[i]) * f; at.forEach((a, c) => { const d = sd * (w + a + (c > 0 && c < 4 ? Math.sin(t * 1.9 + sd) * 0.02 + Math.sin(t * 5.3) * 0.015 : 0)), x = cx - Math.sin(h) * d, y = cy + Math.cos(h) * d, g = (p: number, q: number) => gr.height(p, q), z = g(x, y) + (c === 0 || c === W - 1 ? -0.05 : c === 1 ? 0.004 : 0.012) - (gr.sideEdge(x, y) < 0.1 || laid(x, y) ? 0.07 : 0), /* passes under side roads and pavements */ e = 0.4, u = (g(x - e, y) - g(x + e, y)) / (2 * e), v = (g(x, y - e) - g(x, y + e)) / (2 * e), l = 1 / Math.hypot(u, v, 1); pos.push(x, y, z); nor.push(u * l, v * l, l); uv.push(x / (2 * half) + 0.5, y / (2 * half) + 0.5); if (k && c) { const q = k * W + c; idx.push(q - W - 1, q - 1, q, q - W - 1, q, q - W); } }); }
    const P = new Float32Array(pos), I = new Uint32Array(idx); upward(P, I); const m = new THREE.Mesh(geom(P, nor, uv, I), mat); m.receiveShadow = true; out.add(m);
  } return out;
}

/** Ring of coarser terrain around a finished square. */
export function ringTerrain(height: H, mat: THREE.Material, half: number, hole: number, step: number): THREE.Mesh {
  const n = Math.round((2 * half) / step), N = n + 1, z = new Float32Array(N * N), id = new Int32Array(N * N).fill(-1), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], X = (a: number) => -half + a * step, c0 = Math.round((half - hole) / step), c1 = n - c0;
  const inn = (a: number, b: number) => a > c0 && a < c1 && b > c0 && b < c1; for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) z[b * N + a] = inn(a, b) && a > c0 + 1 && a < c1 - 1 && b > c0 + 1 && b < c1 - 1 ? 0 : height(X(a), X(b));
  const v = (a: number, b: number) => { const k = b * N + a; if (id[k] < 0) { id[k] = pos.length / 3; const a0 = Math.max(0, a - 1), a1 = Math.min(n, a + 1), b0 = Math.max(0, b - 1), b1 = Math.min(n, b + 1), u = (z[b * N + a0] - z[b * N + a1]) / ((a1 - a0) * step), w = (z[b0 * N + a] - z[b1 * N + a]) / ((b1 - b0) * step), l = 1 / Math.hypot(u, w, 1); pos.push(X(a), X(b), z[k]); nor.push(u * l, w * l, l); uv.push(a / n, b / n); } return id[k]; };
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { if (a >= c0 && a < c1 && b >= c0 && b < c1) continue; const p = v(a, b), q = v(a + 1, b), r = v(a + 1, b + 1), s = v(a, b + 1); idx.push(p, q, r, p, r, s); }
  const edge = (f: (k: number) => number) => { let pv = -1, pd = -1; for (let k = c0; k <= c1; k++) { const w = f(k); pos.push(pos[w * 3], pos[w * 3 + 1], pos[w * 3 + 2] - step * 1.5); nor.push(nor[w * 3], nor[w * 3 + 1], nor[w * 3 + 2]); uv.push(uv[w * 2], uv[w * 2 + 1]); const d = pos.length / 3 - 1; if (pv >= 0) idx.push(pv, pd, d, pv, d, w, pv, d, pd, pv, w, d); pv = w; pd = d; } };
  edge((k) => v(c0, k)); edge((k) => v(c1, k)); edge((k) => v(k, c0)); edge((k) => v(k, c1)); const m = new THREE.Mesh(geom(pos, nor, uv, idx), mat); m.receiveShadow = true; return m;
}

/** Paved ribbon with a small rolled edge. */
export function roadRibbon(r: RoadPath, zAt: (i: number, t: number, d: number) => number, mat: THREE.Material, lift = 0): THREE.Group {
  const out = new THREE.Group(), SUB = r.ds > 1.5 ? 2 : 2, cols = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1], W = cols.length + 2, SEG = Math.round(60 / r.ds);
  for (let s0 = 0; s0 < r.n - 1; s0 += SEG) {
    const s1 = Math.min(r.n - 1, s0 + SEG), rows = (s1 - s0) * SUB + 1, pos = new Float32Array(rows * W * 3), nor = new Float32Array(rows * W * 3), uv = new Float32Array(rows * W * 2), hw = new Float32Array(rows * W), idx: number[] = [];
    for (let k = 0; k < rows; k++) {
      let i = Math.min(r.n - 2, s0 + Math.floor(k / SUB)); const t = s0 + k / SUB - i, L = (a: Float64Array) => { const p = a[Math.max(0, i - 1)], q = a[i], u = a[i + 1], v = a[Math.min(r.n - 1, i + 2)]; return q + 0.5 * t * (u - p + t * (2 * p - 5 * q + 4 * u - v + t * (3 * (q - u) + v - p))); };
      const h = r.hdg[i] + (r.hdg[i + 1] - r.hdg[i]) * t, x = L(r.x), y = L(r.y), w = r.hw[i] + (r.hw[i + 1] - r.hw[i]) * t, nx = -Math.sin(h), ny = Math.cos(h), g = zAt(i, t, 1) - zAt(i, t, 0), sl = (r.z[i + 1] - r.z[i]) / r.ds, tx = Math.cos(h), ty = Math.sin(h);
      for (let c = 0; c < W; c++) { const skirt = c === 0 || c === W - 1, d = skirt ? Math.sign(c - 1) * (w + 0.1) : cols[c - 1] * w, q = k * W + c; pos.set([x + nx * d, y + ny * d, zAt(i, t, Math.max(-w, Math.min(w, d))) + lift - (skirt ? 0.16 : 0)], q * 3); const a = -nx * g - tx * sl, b = -ny * g - ty * sl, l = 1 / Math.hypot(a, b, 1); nor.set([a * l, b * l, l], q * 3); uv.set([(i + t) * r.ds, d], q * 2); hw[q] = w; if (k && c) idx.push(q - W - 1, q - 1, q, q - W - 1, q, q - W); }
    }
    // rows run forwards and columns to the left, so flip for upward faces
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    const g = geom(pos, nor, uv, idx); g.setAttribute('hw', new THREE.BufferAttribute(hw, 1)); const a = g.index!.array as Uint32Array; upward(pos, a); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; out.add(m);
  }
  return out;
}
function upward(p: Float32Array, a: Uint32Array) { for (let i = 0; i < a.length; i += 3) { const u = a[i] * 3, v = a[i + 1] * 3, w = a[i + 2] * 3, z = (p[v] - p[u]) * (p[w + 1] - p[u + 1]) - (p[v + 1] - p[u + 1]) * (p[w] - p[u]); if (z < 0) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } } }
