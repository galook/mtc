/** Works out what hides the bike from a camera: tree crowns, trunks, the ground and houses. No graphics, so tests can use it. */
export interface Tree { x: number; y: number; /** Crown radius and height in metres */ r: number; h?: number; kind?: string }
export type HeightAt = (x: number, y: number) => number;
/** True inside a building, see world/walls.ts */
export type Inside = (x: number, y: number, z: number) => boolean;
export type P3 = [number, number, number];

const CELL = 8, STEP = 2;
/** How a tree is drawn, see plant() in plants.ts: where the leaves begin, and how wide they are at a share `f` of the height. */
interface Crown { x: number; y: number; z: number; h: number; wide: number; low: number; trunk: number; cone: boolean; both: boolean; mark: number }
const across = (c: Crown, f: number): number => {
  if (f <= c.low || f >= 1) return 0;
  const g = (f - c.low) / (1 - c.low), cone = c.h * (0.17 * (1 - g) ** 0.75 + 0.03), ball = c.wide * Math.sqrt(Math.max(0, 1 - (2 * g - 1) ** 2));
  return c.both ? Math.max(cone, ball) : c.cone ? cone : ball;
};

export class Sight {
  private grid = new Map<number, Crown[]>(); private tiles = new Map<number, Float32Array>(); private mark = 0;
  constructor(private height: HeightAt, trees: Tree[] = [], public inside: Inside | null = null) {
    for (const t of trees) {
      const h = t.h ?? Math.max(3, t.r * 4), bush = t.kind === 'bush', cone = t.kind === 'conifer', both = !t.kind;
      const c: Crown = { x: t.x, y: t.y, z: NaN, h: bush ? h * 1.1 : h, wide: t.r * (bush ? 1.4 : 1.3), low: bush ? 0 : cone || both ? 0.06 : 0.14, trunk: bush ? 0 : cone ? h * 0.015 : t.r * 0.066, cone, both, mark: 0 };
      const R = cone ? h * 0.2 : both ? Math.max(c.wide, h * 0.2) : c.wide;
      for (let i = Math.floor((t.x - R) / CELL); i <= Math.floor((t.x + R) / CELL); i++) for (let j = Math.floor((t.y - R) / CELL); j <= Math.floor((t.y + R) / CELL); j++) { const k = i * 4096 + j, l = this.grid.get(k); if (l) l.push(c); else this.grid.set(k, [c]); }
    }
  }
  /** Ground level, read once per square metre and then remembered. */
  ground(x: number, y: number): number {
    const u = Math.floor(x), v = Math.floor(y), a = x - u, b = y - v; return (this.at(u, v) * (1 - a) + this.at(u + 1, v) * a) * (1 - b) + (this.at(u, v + 1) * (1 - a) + this.at(u + 1, v + 1) * a) * b;
  }
  private at(u: number, v: number): number {
    const k = (u >> 5) * 4096 + (v >> 5); let t = this.tiles.get(k); if (!t) this.tiles.set(k, (t = new Float32Array(1024).fill(NaN)));
    const i = (v & 31) * 32 + (u & 31), z = t[i]; return z === z ? z : (t[i] = this.height(u, v));
  }
  /** Metres to the nearest leaves or trunk at this point, up to `far`; 0 inside a crown. */
  room(x: number, y: number, z: number, far = 3): number {
    let best = far; for (const c of this.grid.get(Math.floor(x / CELL) * 4096 + Math.floor(y / CELL)) ?? []) { const d = Math.hypot(c.x - x, c.y - y); best = Math.min(best, Math.max(0, d - this.radius(c, z)), Math.max(0, d - c.trunk - 0.3)); } return best;
  }
  private radius(c: Crown, z: number) { if (c.z !== c.z) c.z = this.ground(c.x, c.y); return across(c, (z - c.z) / c.h); }
  /** Share of the view from `a` that reaches `b`: 1 is clear, 0 is hidden. Thin leaves let some of it through. */
  clear(a: ArrayLike<number>, b: ArrayLike<number>): number {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz); if (L < 0.5) return 1;
    // the ground and houses; the last bit is left out because the bike stands on the ground
    const n = Math.max(2, Math.ceil(L / STEP)); for (let q = 1; q < n; q++) { const f = q / n, x = a[0] + dx * f, y = a[1] + dy * f, z = a[2] + dz * f; if (this.ground(x, y) > z || this.inside?.(x, y, z)) return 0; }
    const mark = ++this.mark, m = Math.max(1, Math.ceil(L / (CELL / 4))), flat = dx * dx + dy * dy; let light = 1, last = NaN;
    for (let q = 0; q <= m; q++) {
      const k = Math.floor((a[0] + (dx * q) / m) / CELL) * 4096 + Math.floor((a[1] + (dy * q) / m) / CELL); if (k === last) continue; last = k; const l = this.grid.get(k); if (!l) continue;
      for (const c of l) {
        if (c.mark === mark) continue; c.mark = mark; const f = flat > 1e-6 ? Math.max(0, Math.min(1, ((c.x - a[0]) * dx + (c.y - a[1]) * dy) / flat)) : 0, off = Math.hypot(a[0] + dx * f - c.x, a[1] + dy * f - c.y), R = Math.max(c.wide, c.cone || c.both ? c.h * 0.2 : 0); if (off > R) continue;
        const z = a[2] + dz * f; if (off < c.trunk && f > 0.01 && f < 0.99) { this.radius(c, z); if (z > c.z - 0.5 && z < c.z + c.h * 0.7) return 0; }
        // how many metres of leaves the view goes through
        const half = Math.sqrt(R * R - off * off) / Math.sqrt(flat || 1), f0 = Math.max(0, f - half), f1 = Math.min(1, f + half), w = (f1 - f0) * L, s = Math.max(1, Math.ceil(w / 0.35)); let leaves = 0;
        for (let i = 0; i < s; i++) { const g = f0 + ((f1 - f0) * (i + 0.5)) / s, x = a[0] + dx * g - c.x, y = a[1] + dy * g - c.y; if (Math.hypot(x, y) < this.radius(c, a[2] + dz * g)) leaves += w / s; }
        light *= Math.max(0, 1 - leaves / 0.8); if (light < 0.02) return 0;
      }
    }
    return light;
  }
}
