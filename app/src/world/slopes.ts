/** Trees on the slopes beyond the detailed square, where a photo alone looks like a painted hill. No graphics, so it runs in tests. */
import type { Canopy } from './canopy';
import { fillRings, type Grid } from './crowns';
import type { OsmArea } from './geo';
import { density } from './stands';
import { growth, rng } from './vegetation';

export interface FarTree { x: number; y: number; /** Height in metres */ h: number; cone: boolean }
export interface FarSite {
  survey: Canopy; areas: OsmArea[]; lat: number; altitude: number; /** The detailed square, which has its own trees, reaches this far from the middle [m] */ from: number;
  /** The last trees stand this far out [m] */ reach: number; /** Most trees on a hectare: young woods hold more than anybody can tell apart from here */ most: number;
}
/** Side of the squares the trees come in [m] */
export const PATCH = 300;
/** Over this last share of the way the woods get lower and thinner, so they sink into the photo and do not end in a line. */
const FADE = 0.2, LEAST = 4, /** Taller than any tree in Europe: a mast, or a mistake */ TALLEST = 55;
const BARE = /^(bare_rock|scree|cliff|glacier)$/;

/** One square of the land after the other, so that the caller can spread the work over many frames. Squares without trees are left out. */
export function* farTrees(s: FarSite): Generator<FarTree[]> {
  const { survey, from, reach } = s, { n, half, h, green } = survey, g: Grid = { n, half }, R = rng(91), k = n / (2 * half), { built, kindAt } = growth(g, s.areas, s.lat, s.altitude, R), no = new Uint8Array(n * n); for (const a of s.areas) if (BARE.test(a.tags.natural ?? '')) fillRings(g, no, [...a.outer, ...a.inner], 1);
  const gap = Math.sqrt(1e4 / s.most), N = Math.ceil((2 * reach) / PATCH), per = Math.round(PATCH / gap), step = PATCH / per;
  for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
    const x0 = -reach + a * PATCH, y0 = -reach + b * PATCH, out: FarTree[] = [];
    for (let v = 0; v < per; v++) for (let u = 0; u < per; u++) {
      const x = x0 + (u + 0.1 + 0.8 * R()) * step, y = y0 + (v + 0.1 + 0.8 * R()) * step, luck = R(), far = Math.hypot(x, y), left = Math.min(1, (1 - far / reach) / FADE); if (Math.max(Math.abs(x), Math.abs(y)) < from || far > reach || luck > 0.25 + left * 0.75) continue;
      const i = Math.floor((x + half) * k), j = Math.floor((half - y) * k), c = j * n + i; if (i < 1 || j < 1 || i >= n - 1 || j >= n - 1 || built[c] || no[c] || (green && green[c] < 0)) continue;
      let top = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const e = c + q * n + p; if (!built[e]) top = Math.max(top, h[e]); } if (top < LEAST || top > TALLEST || h[c] < top * 0.4 || R() * s.most > density(top)) continue;
      out.push({ x, y, h: top * (0.82 + 0.18 * R()) * (0.3 + 0.7 * left), cone: kindAt(x, y, top) === 'conifer' });
    }
    if (out.length) yield out;
  }
}
