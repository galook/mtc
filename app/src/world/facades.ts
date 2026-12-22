import type { Solid } from '../ride/solids';
import type { House } from './houses';
import { pieceAt, roofAt, type P2 } from './roofs';

/**
 * The outside walls of houses as things to crash into, where and as high as they are drawn, cut into short pieces.
 * Walls against a neighbour are left out, and so is what stands open: canopies, yards, and wherever `open` says a road goes through.
 */
export function facades(list: House[], height: (x: number, y: number) => number, open: (h: House, x: number, y: number) => boolean): Solid[] {
  const out: Solid[] = [];
  for (const h of list) if (h.style !== 'canopy') for (const r of [...h.rings, ...h.holes]) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) return; const ex = (b[0] - a[0]) / L, ey = (b[1] - a[1]) / L, n = Math.ceil(L / (h.through ? 0.5 : 3)), at = (d: number): P2 => [a[0] + ex * d, a[1] + ey * d];
    for (let k = 0; k < n; k++) {
      const [x, y] = at(((k + 0.5) * L) / n), X = x - ey * 0.05, Y = y + ex * 0.05, pc = h.roof.pieces; if (h.party(x + ey * 0.7, y - ex * 0.7) || (pc && pc.yard[pieceAt(pc, X, Y)]) || open(h, x, y)) continue;
      const z = height(x, y), top = roofAt(h.roof, X, Y) - z; if (top < 0.4) continue; const [x0, y0] = at((k * L) / n), [x1, y1] = at(((k + 1) * L) / n); out.push({ x0, y0, x1, y1, z, top, r: 0, nx: ey, ny: -ex, what: 'house' }); // the open air is on the right of every outline
    }
  });
  return out;
}
