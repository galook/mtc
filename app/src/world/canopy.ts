import type { Frame } from './geo';

/** Measured height of trees and bushes around the bend; see server/canopy.ts for the sources. */
export interface Canopy { credit: string; source: string; half: number; n: number; /** Height above ground in metres at a point of the local frame. */ at(x: number, y: number): number }
export interface Plant { x: number; y: number; h: number; /** Crown radius in metres */ r: number }

export async function loadCanopy(f: Frame, half: number, patience = 12000): Promise<Canopy | null> {
  try {
    const n = Math.round(half * 4), r = await fetch(`/canopy?lat=${f.lat.toFixed(6)}&lon=${f.lon.toFixed(6)}&half=${half}&n=${n}`, { signal: AbortSignal.timeout(patience) }); if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer()), cut = b.indexOf(10), m = JSON.parse(new TextDecoder().decode(b.subarray(0, cut))) as { source: string; credit: string; unit: number }, d = b.subarray(cut + 1); if (d.length !== n * n) return null; const k = n / (2 * half);
    return { credit: m.credit, source: m.source, half, n, at: (x, y) => { const i = Math.floor((x + half) * k), j = Math.floor((half - y) * k); return i < 0 || j < 0 || i >= n || j >= n ? 0 : d[j * n + i] * m.unit; } };
  } catch { return null; }
}
/** Crown radius that goes with a height: slim for tall trees, round for bushes. */
export const crown = (h: number) => (h < 4 ? 0.45 + h * 0.3 : 1.1 + h * 0.1);

/**
 * Finds single plants in the height map. Tops come first, tallest to smallest, each claiming the
 * space of its crown; what is still tall and unclaimed is then filled in, which covers smooth
 * canopies where no tops show.
 */
export function findPlants(c: Canopy, half: number, rnd: () => number, least = 0.9): Plant[] {
  const S = 0.5, N = Math.round((2 * half) / S), h = new Float32Array(N * N), X = (i: number) => -half + (i + 0.5) * S; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = c.at(X(i), X(j));
  const order = Array.from({ length: Math.ceil(56 / 0.2) }, () => [] as number[]), taken = new Uint8Array(N * N), out: Plant[] = []; for (let k = 0; k < h.length; k++) if (h[k] >= least) order[Math.min(order.length - 1, Math.floor(h[k] / 0.2))].push(k);
  const claim = (i: number, j: number, r: number) => { const R = Math.ceil(r / S); for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const u = i + a, v = j + b; if (u >= 0 && v >= 0 && u < N && v < N && (a * a + b * b) * S * S <= r * r) taken[v * N + u] = 1; } };
  for (let pass = 0; pass < 2; pass++) for (let q = order.length - 1; q >= 0; q--) {
    const l = order[q]; for (let k = l.length - 1; k > 0; k--) { const m = (rnd() * (k + 1)) | 0, t = l[k]; l[k] = l[m]; l[m] = t; }
    for (const k of l) {
      if (taken[k]) continue; const i = k % N, j = (k / N) | 0, z = h[k];
      if (!pass) { let top = true; for (let b = -2; b <= 2 && top; b++) for (let a = -2; a <= 2; a++) { const u = i + a, v = j + b; if (u >= 0 && v >= 0 && u < N && v < N && h[v * N + u] > z) { top = false; break; } } if (!top) continue; }
      const r = crown(z); claim(i, j, r * (z < 4 ? 0.95 : 0.85)); out.push({ x: X(i) + (rnd() - 0.5) * S, y: X(j) + (rnd() - 0.5) * S, h: z, r });
    }
  } return out;
}
