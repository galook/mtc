import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Frame, Osm, OsmArea, OsmWay } from './geo';

/**
 * Roads, woods and buildings read from the same vector tiles the map is drawn with. They are always
 * there when the map is, so a turn you can see can be ridden even when the detailed road data is not answering.
 */
const Z = 14, E = 4096;
export type TileGet = (x: number, y: number) => Promise<Uint8Array | null>;
const web: TileGet = async (x, y) => { for (let a = 0; a < 3; a++) try { if (a) await new Promise((f) => setTimeout(f, a * 700)); const r = await fetch(`/geo/tile/vec/${Z}/${x}/${y}`); if (r.status === 404 || r.status === 204) return null; if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch { /* once more */ } throw new Error('The map did not load here. Try again in a moment.'); };
const CLASS: Record<string, string> = { minor: 'residential', busway: 'service', motorway: 'motorway', trunk: 'trunk', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary', service: 'service', track: 'track', raceway: 'raceway' };

type P = [number, number];
interface Raw { tags: Record<string, string>; layer: number; pts: P[] } // whole-world pixels at zoom 14
interface Tile { roads: Raw[]; names: { name?: string; ref?: string; cls: string; pts: P[] }[]; areas: { tags: Record<string, string>; rings: P[][] }[] }
const store = new Map<string, Promise<Tile | null>>();

/** Cut a line to its own tile, so neighbouring tiles meet exactly at the border and nothing is there twice. */
function cut(l: { x: number; y: number }[]): P[][] {
  const out: P[][] = []; let cur: P[] = [];
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], dx = b.x - a.x, dy = b.y - a.y; let t0 = 0, t1 = 1, hit = true;
    for (const [p, q] of [[-dx, a.x], [dx, E - a.x], [-dy, a.y], [dy, E - a.y]]) { if (p === 0) { if (q < 0) hit = false; } else { const r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } }
    if (!hit || t0 >= t1) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    const s: P = [a.x + dx * t0, a.y + dy * t0], e: P = [a.x + dx * t1, a.y + dy * t1]; if (t0 > 0 || !cur.length) { if (cur.length > 1) out.push(cur); cur = [s]; } cur.push(e); if (t1 < 1) { out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur); return out;
}
function read(b: Uint8Array, tx: number, ty: number): Tile {
  const t = new VectorTile(new PbfReader(b)), X = tx * E, Y = ty * E, move = (l: P[]) => l.map(([x, y]): P => [x + X, y + Y]), all = (n: string, f: (q: VectorTileFeature, p: any) => void) => { const l = t.layers[n]; if (l) for (let i = 0; i < l.length; i++) { const q = l.feature(i); f(q, q.properties); } };
  const o: Tile = { roads: [], names: [], areas: [] };
  all('transportation', (q, p) => {
    const c = CLASS[String(p.class)]; if (!c || q.type !== 2) return; const tags: Record<string, string> = { highway: c + (Number(p.ramp) && /motorway|trunk|primary|secondary|tertiary/.test(c) ? '_link' : '') };
    if (p.brunnel === 'bridge') tags.bridge = 'yes'; if (p.brunnel === 'tunnel') tags.tunnel = 'yes'; if (p.surface === 'unpaved') tags.surface = 'unpaved'; else if (p.surface === 'paved') tags.surface = 'paved'; if (Number(p.oneway)) tags.oneway = String(p.oneway) === '-1' ? '-1' : 'yes';
    for (const g of q.loadGeometry()) for (const l of cut(g)) o.roads.push({ tags, layer: Number(p.layer) || (p.brunnel === 'bridge' ? 1 : p.brunnel === 'tunnel' ? -1 : 0), pts: move(l) });
  });
  all('transportation_name', (q, p) => { if (q.type !== 2 || !(p.name || p.ref)) return; for (const g of q.loadGeometry()) o.names.push({ name: p.name && String(p.name), ref: p.ref && String(p.ref), cls: CLASS[String(p.class)] ?? '', pts: move(g.map((v): P => [v.x, v.y])) }); });
  const area = (n: string, f: (p: any) => Record<string, string> | null) => all(n, (q, p) => { const tags = q.type === 3 ? f(p) : null; if (tags) o.areas.push({ tags, rings: q.loadGeometry().map((g) => move(g.map((v): P => [v.x, v.y]))) }); });
  area('landcover', (p) => (p.class === 'wood' ? { natural: 'wood' } : p.subclass === 'scrub' || p.subclass === 'heath' ? { natural: 'scrub' } : null)); area('water', () => ({ natural: 'water' })); area('building', (p) => ({ building: 'yes', ...(p.render_height ? { height: String(p.render_height) } : {}) }));
  return o;
}
const tile = (x: number, y: number, get: TileGet) => { const k = `${x}/${y}`; let p = store.get(k); if (!p) { if (store.size > 60) store.delete(store.keys().next().value!); p = get(x, y).then((b) => (b?.length ? read(b, x, y) : null)); p.catch(() => store.delete(k)); store.set(k, p); } return p; };

export async function loadTiles(f: Frame, half: number, get: TileGet = web, scenery = true): Promise<Osm> {
  const a = f.px(-half, half, Z, E), b = f.px(half, -half, Z, E), jobs: Promise<Tile | null>[] = []; for (let x = Math.floor(a[0] / E); x <= Math.floor(b[0] / E); x++) for (let y = Math.floor(a[1] / E); y <= Math.floor(b[1] / E); y++) jobs.push(tile(x, y, get));
  const T = (await Promise.all(jobs)).filter(Boolean) as Tile[], near = (l: P[], m = 0) => { let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18; for (const [x, y] of l) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 > a[0] - m && x0 < b[0] + m && y1 > a[1] - m && y0 < b[1] + m; };
  const roads = T.flatMap((t) => t.roads).filter((r) => near(r.pts)), local = (p: P): P => f.fromPx(p[0], p[1], Z, E);
  const ways = join(roads, T.flatMap((t) => t.names).filter((n) => near(n.pts, 50)), local);
  // one feature can hold thousands of separate outlines, so each outline is checked and kept by itself
  const areas: OsmArea[] = []; if (scenery) for (const t of T) for (const q of t.areas) {
    let cur: OsmArea | null = null, first = 0; for (const r of q.rings) {
      let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[i][1] + r[j][1]); first ||= Math.sign(s); const outer = Math.sign(s) === first; if (outer) cur = null; if (r.length < 3 || (outer ? !near(r) : !cur)) continue;
      const m = r.map(local); if (m[0][0] !== m[m.length - 1][0] || m[0][1] !== m[m.length - 1][1]) m.push(m[0]); if (outer) areas.push((cur = { tags: q.tags, outer: [m], inner: [] })); else cur!.inner.push(m);
    }
  }
  return { ways, areas, trees: [] };
}

/** Tiles hold loose lines. Give points that coincide the same number, and add the junction points that simplifying the lines removed. */
function join(roads: Raw[], names: Tile['names'], local: (p: P) => P): OsmWay[] {
  const id = new Map<string, number>(), pos: P[] = [], cell = 48, grid = new Map<number, [number, number][]>(), key = (x: number, y: number) => Math.floor(x / cell) * 1e8 + Math.floor(y / cell);
  const node = (p: P): number => { const x = Math.round(p[0]), y = Math.round(p[1]), edge = x % E === 0 || y % E === 0; let n = id.get(`${x},${y}`); if (n === undefined && edge) for (let d = 1; d < 5 && n === undefined; d++) for (const s of [d, -d]) n ??= x % E === 0 ? id.get(`${x},${y + s}`) : id.get(`${x + s},${y}`); if (n === undefined) { n = pos.length; pos.push([x, y]); id.set(`${x},${y}`, n); } return n; };
  const W = roads.map((r) => { const nodes = r.pts.map(node).filter((n, i, a) => !i || n !== a[i - 1]); return { ...r, nodes }; }).filter((w) => w.nodes.length > 1), used = new Map<number, number>(); for (const w of W) for (const n of new Set(w.nodes)) used.set(n, (used.get(n) ?? 0) + 1);
  W.forEach((w, k) => { for (let i = 1; i < w.nodes.length; i++) { const p = pos[w.nodes[i - 1]], q = pos[w.nodes[i]]; const x0 = Math.floor(Math.min(p[0], q[0]) / cell), x1 = Math.floor(Math.max(p[0], q[0]) / cell), y0 = Math.floor(Math.min(p[1], q[1]) / cell), y1 = Math.floor(Math.max(p[1], q[1]) / cell); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const c = x * 1e8 + y; (grid.get(c) ?? grid.set(c, []).get(c)!).push([k, i]); } } });
  const add = new Map<number, { i: number; t: number; n: number }[]>(), put = (k: number, i: number, t: number, n: number) => { if (!W[k].nodes.includes(n)) (add.get(k) ?? add.set(k, []).get(k)!).push({ i, t, n }); };
  W.forEach((w, k) => w.nodes.forEach((n, j) => { // a point of this road that lies on another road
    if ((used.get(n) ?? 0) > 1) return; const p = pos[n], end = j === 0 || j === w.nodes.length - 1, tol = end ? 3.2 : 1.6; let b: [number, number, number] | null = null, bd = tol;
    for (const dx of [-tol, tol]) for (const dy of [-tol, tol]) for (const [m, i] of grid.get(key(p[0] + dx, p[1] + dy)) ?? []) { if (m === k || (W[m].layer !== w.layer && !end)) continue; const a = pos[W[m].nodes[i - 1]], c = pos[W[m].nodes[i]], ex = c[0] - a[0], ey = c[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey))), d = Math.hypot(a[0] + ex * t - p[0], a[1] + ey * t - p[1]); if (d < bd) { bd = d; b = [m, i, t]; } }
    if (b) put(b[0], b[1], b[2], n);
  }));
  for (const c of grid.values()) for (let u = 0; u < c.length; u++) for (let v = u + 1; v < c.length; v++) { // roads that cross on the level without a shared point
    const [k, i] = c[u], [m, j] = c[v]; if (k === m || W[k].layer !== W[m].layer) continue; const a = pos[W[k].nodes[i - 1]], b = pos[W[k].nodes[i]], p = pos[W[m].nodes[j - 1]], q = pos[W[m].nodes[j]], D = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]); if (!D) continue; const t = ((p[0] - a[0]) * (q[1] - p[1]) - (p[1] - a[1]) * (q[0] - p[0])) / D, s = ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / D;
    const la = Math.hypot(b[0] - a[0], b[1] - a[1]), lb = Math.hypot(q[0] - p[0], q[1] - p[1]); if (t * la < 1.7 || (1 - t) * la < 1.7 || s * lb < 1.7 || (1 - s) * lb < 1.7) continue; const n = node([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); put(k, i, t, n); put(m, j, s, n);
  }
  const named = (w: Raw): { name?: string; ref?: string } => { let L = 0, m: P = w.pts[0]; for (let i = 1; i < w.pts.length; i++) { const l = Math.hypot(w.pts[i][0] - w.pts[i - 1][0], w.pts[i][1] - w.pts[i - 1][1]); if (l > L) { L = l; m = [(w.pts[i][0] + w.pts[i - 1][0]) / 2, (w.pts[i][1] + w.pts[i - 1][1]) / 2]; } } let bd = 3, o = {}; const cls = w.tags.highway.replace('_link', ''); for (const n of names) { if (n.cls && n.cls !== cls) continue; for (let i = 1; i < n.pts.length; i++) { const a = n.pts[i - 1], b = n.pts[i]; if (Math.min(a[0], b[0]) > m[0] + 4 || Math.max(a[0], b[0]) < m[0] - 4) continue; const ex = b[0] - a[0], ey = b[1] - a[1], t = Math.max(0, Math.min(1, ((m[0] - a[0]) * ex + (m[1] - a[1]) * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(a[0] + ex * t - m[0], a[1] + ey * t - m[1]); if (d < bd) { bd = d; o = { ...(n.name ? { name: n.name } : {}), ...(n.ref ? { ref: n.ref } : {}) }; } } } return o; };
  return W.map((w, k) => { let nodes = w.nodes; const ex = add.get(k); if (ex) { ex.sort((p, q) => p.i - q.i || p.t - q.t); const o: number[] = []; let e = 0; for (let i = 0; i < nodes.length; i++) { while (e < ex.length && ex[e].i === i) { if (o[o.length - 1] !== ex[e].n) o.push(ex[e].n); e++; } if (o[o.length - 1] !== nodes[i]) o.push(nodes[i]); } nodes = o; } return { id: k + 1, tags: { ...w.tags, ...named(w) }, nodes, pts: nodes.map((n) => local(pos[n])) }; });
}
