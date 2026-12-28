import { L, type Bike } from '../physics/bike';

/** Something by the road that does not give way: a line on the ground with a thickness and a height. */
export interface Solid { x0: number; y0: number; x1: number; y1: number; /** Ground level and height above it */ z: number; top: number; r: number; /** Which way it faces, towards the road; 0, 0 for things you can hit from any side */ nx: number; ny: number; what: 'guardrail' | 'stone' | 'tree' | 'house' | 'fence' }
/** A contact with one of them. */
export interface Knock { x: number; y: number; z: number; /** Height above the ground */ up: number; force: number; into: number; vx: number; vy: number; what: Solid['what'] }
const CELL = 4;
/** Everything solid beside the road, sorted into squares so only the nearest few are ever checked. */
export class Solids {
  private grid = new Map<string, Solid[]>(); count = 0;
  add(s: Solid) { this.count++; const k = new Set([this.key(s.x0, s.y0), this.key(s.x1, s.y1)]); for (const q of k) { const l = this.grid.get(q); if (l) l.push(s); else this.grid.set(q, [s]); } }
  /** Each of them once. */
  all() { return new Set([...this.grid.values()].flat()); }
  private key(x: number, y: number) { return `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`; }
  near(x: number, y: number, out: Set<Solid>) { out.clear(); for (const a of [-CELL, 0, CELL]) for (const b of [-CELL, 0, CELL]) for (const s of this.grid.get(this.key(x + a, y + b)) ?? []) out.add(s); return out; }
}
const hit = { nx: 0, ny: 0, pen: 0 };
/** How deep a ball of radius `pad` is inside `s`, and the way out. `cx, cy` is the middle of whatever the ball belongs to: once that is past a rail, the rail lets go. A house does not, there is no getting over it. */
export function inside(s: Solid, x: number, y: number, z: number, pad: number, cx: number, cy: number): typeof hit | null {
  if (z > s.z + s.top || z < s.z - 1.5) return null; const ex = s.x1 - s.x0, ey = s.y1 - s.y0, l = ex * ex + ey * ey, u = l > 0 ? ((x - s.x0) * ex + (y - s.y0) * ey) / l : 0;
  if (s.nx || s.ny) { if (u < 0 || u > 1) return null; const d = (x - s.x0) * s.nx + (y - s.y0) * s.ny, pen = s.r + pad - d; if (pen <= 0 || d < -0.9 || (cx - s.x0) * s.nx + (cy - s.y0) * s.ny < (s.what === 'house' ? -0.9 : -0.3)) return null; hit.nx = s.nx; hit.ny = s.ny; hit.pen = pen; return hit; }
  const q = Math.max(0, Math.min(1, u)), dx = x - s.x0 - ex * q, dy = y - s.y0 - ey * q, d = Math.hypot(dx, dy); if (d >= s.r + pad || d < 1e-6) return null; hit.nx = dx / d; hit.ny = dy / d; hit.pen = s.r + pad - d; return hit;
}

/**
 * Goes through everything a ball touches until `push` says that was enough. Of the walls of houses only the one it is least deep in counts:
 * just inside a corner it is behind two of them, and only the nearer one is the way it came.
 */
export function touching(set: Iterable<Solid>, x: number, y: number, z: number, pad: number, cx: number, cy: number, push: (s: Solid, q: typeof hit) => boolean | void) {
  let wall: Solid | null = null, nx = 0, ny = 0, pen = 1e9; for (const s of set) { const q = inside(s, x, y, z, pad, cx, cy); if (!q) continue; if (s.what === 'house') { if (q.pen < pen) { wall = s; nx = q.nx; ny = q.ny; pen = q.pen; } } else if (push(s, q)) return; }
  if (wall) push(wall, { nx, ny, pen });
}

const TYRES: [number, [number, number, number]][] = [[L.fork, [1.78, 0, 0.32]], [L.swing, [-0.28, 0, 0.31]]];
/** Pushes the bike off the solids it runs into. Works as an extra force in the bike's own equations of motion. */
export class Barrier {
  hits: Knock[] = []; /** How hard a player's bike is being pushed away right now [m/s2], and by what */ shove = 0; by: Solid['what'] = 'guardrail'; private set = new Set<Solid>(); private at = [1e9, 1e9];
  /** `firm`: a player's bike cannot be squeezed past anything, however gently it is ridden into it; it slides along. */
  constructor(private solids: Solids, private firm = false) {}
  get force() { return this.hits.reduce((a, h) => Math.max(a, h.force), 0); }
  push = (b: Bike) => {
    this.hits.length = this.shove = 0; const c = b.pos; if (Math.hypot(c[0] - this.at[0], c[1] - this.at[1]) > 1) { this.solids.near(c[0], c[1], this.set); this.at = [c[0], c[1]]; } if (!this.set.size) return;
    if (this.firm && b.riderOn) this.hold(b);
    let worst = 0, nx = 0, ny = 0, top = 0; const one = (link: number, p: ArrayLike<number>, pad: number) => {
      const x = b.point(link, p); touching(this.set, x[0], x[1], x[2], pad, c[0], c[1], (s, q) => {
        const o = link * 3, W = b.W, V = b.V, dx = x[0] - b.P[o], dy = x[1] - b.P[o + 1], dz = x[2] - b.P[o + 2], vx = V[o] + W[o + 1] * dz - W[o + 2] * dy, vy = V[o + 1] + W[o + 2] * dx - W[o] * dz, vz = V[o + 2] + W[o] * dy - W[o + 1] * dx;
        const vn = vx * q.nx + vy * q.ny; if (b.riderOn && (vn > -1.2 || x[2] - s.z > 0.55)) return; // a rider in control can lean the bars over a rail or brush along it
        const N = Math.max(0, Math.min(20000, 1.3e5 * q.pen - 4200 * vn)); if (N <= 0) return; const sx = vx - vn * q.nx, sy = vy - vn * q.ny, sl = Math.hypot(sx, sy, vz), f = (0.25 * N) / Math.max(0.3, sl); b.force(link, x[0], x[1], x[2], q.nx * N - sx * f, q.ny * N - sy * f, -vz * f);
        this.hits.push({ x: x[0], y: x[1], z: x[2], up: Math.max(0, x[2] - s.z), force: N, into: Math.max(0, -vn), vx: sx, vy: sy, what: s.what }); if (N > worst) { worst = N; nx = q.nx; ny = q.ny; top = s.z + s.top; } return true;
      });
    };
    for (const h of b.p.hard) one(h.link, h.p, 0.03); for (const [l, p] of TYRES) one(l, p, 0.05);
    // The points above only turn the bike. What stops it is the bike and the rail crumpling, which takes most of the speed into the rail within half a metre or so.
    const vn = b.u[0] * nx + b.u[1] * ny; if (worst && vn < -0.5 && c[2] < top + 0.4) { const F = (-b.totalMass * vn) / 0.016, tx = b.u[0] - vn * nx, ty = b.u[1] - vn * ny, f = (0.2 * F) / Math.max(1, Math.hypot(tx, ty)); b.force(L.main, c[0], c[1], c[2], nx * F - tx * f, ny * F - ty * f, 0); }
  };
  /** Each wheel is kept a hand's breadth or two away, by a push on the whole bike that does not tip it over. */
  private hold(b: Bike) {
    const c = b.pos, m = b.totalMass; for (const [link, p] of TYRES) {
      const x = b.point(link, p); touching(this.set, x[0], x[1], x[2], 0.3, c[0], c[1], (s, q) => {
        const o = link * 3, wz = b.W[2], vx = b.V[o] - wz * (x[1] - b.P[o + 1]), vy = b.V[o + 1] + wz * (x[0] - b.P[o]), vn = vx * q.nx + vy * q.ny, N = m * Math.max(0, Math.min(110, 130 * q.pen - 18 * vn)), sx = vx - vn * q.nx, sy = vy - vn * q.ny, f = (0.08 * N) / Math.max(1, Math.hypot(sx, sy));
        this.shove += N / m; this.by = s.what; b.force(L.main, c[0], c[1], c[2], q.nx * N - sx * f, q.ny * N - sy * f, 0); if (vn < -1.2) this.hits.push({ x: x[0], y: x[1], z: x[2], up: Math.max(0, x[2] - s.z), force: N, into: -vn, vx: sx, vy: sy, what: s.what }); return true;
      });
    }
  }
}
