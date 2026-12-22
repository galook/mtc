import type { Canopy } from './canopy';
import { type Cover } from './cover';
import { frontFences, gardens } from './gardens';
import type { Osm, OsmArea } from './geo';
import type { region } from './houses';
import type { RoadPath } from './road';
import type { P2 } from './roofs';

/** Something that stands on one spot; `a` is the way it faces, anticlockwise from east. */
export interface Stand { x: number; y: number; a: number; h: number }
export type Barrier = 'wall' | 'fence' | 'retaining';
/** What a garden fence is made of; mapped ones have none of these, because the map seldom says */
export type Look = 'planks' | 'pales' | 'mesh' | 'plaster' | 'brick';
export interface Line { kind: Barrier; pts: P2[]; h: number; look?: Look }
export interface Street {
  lamps: Stand[]; signals: Stand[]; signs: (Stand & { kind: 'stop' | 'yield' | 'bus' })[]; bollards: Stand[]; benches: Stand[]; bins: Stand[]; pylons: Stand[]; poles: Stand[];
  /** Painted crossings: the road, the point along it, and how wide the paint is along the road */ zebras: { road: RoadPath; main: boolean; i: number }[];
  tracks: { pts: P2[]; street: boolean; wire: boolean }[]; lines: Line[]; wires: { a: Stand; b: Stand; sag: number; reach: number }[]; water: OsmArea[]; pavements: Pavement[];
}
/** A raised pavement along one side of a road: its outer edge for each point of the road, 0 where there is none. */
export interface Pavement { road: RoadPath; main: boolean; side: 1 | -1; width: Float32Array; /** How far the kerb is sunk for a crossing, 0 to 1 */ low: Float32Array }
export interface StreetSite { half: number; osm: Osm; road: RoadPath; sides: RoadPath[]; cover: Cover; survey: Canopy | null; right: boolean; edge(x: number, y: number): number; sideEdge(x: number, y: number): number; /** Roads that gardens open onto and the part of the world, for the fences the map leaves out; without it none are added */ fronts?: { roads: RoadPath[]; where: ReturnType<typeof region> } }

const num = (v?: string) => { const n = parseFloat(v ?? ''); return n > 0 ? n : NaN; };
/** Cut a line into even steps, never losing its corners. */
export function stepped(pts: P2[], step: number): P2[] { const o: P2[] = []; for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step)); for (let k = i === 1 ? 0 : 1; k <= n; k++) o.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]); } return o; }

/** Whether a point lies under a pavement, well inside its outer edge, so that the ground there can be kept out of the way. */
export function paving(list: Pavement[], half: number): (x: number, y: number) => boolean {
  const k = 2, n = Math.ceil(2 * half * k), on = new Uint8Array(n * n); for (const p of list) { const r = p.road; for (let i = 0; i < r.n - 1; i++) { const w = Math.min(p.width[i], p.width[i + 1]); if (!w) continue; const m = Math.max(1, Math.ceil(r.ds * 2.5)); for (let t = 0; t <= m; t++) for (let o = -0.1; o <= w - 0.3; o += 0.35) { const f = t / m, d = p.side * (r.hw[i] + o), h = r.hdg[i] + (r.hdg[i + 1] - r.hdg[i]) * f, a = Math.floor((r.x[i] + (r.x[i + 1] - r.x[i]) * f - Math.sin(h) * d + half) * k), b = Math.floor((r.y[i] + (r.y[i + 1] - r.y[i]) * f + Math.cos(h) * d + half) * k); if (a >= 0 && b >= 0 && a < n && b < n) on[b * n + a] = 1; } } }
  return (x, y) => { const a = Math.floor((x + half) * k), b = Math.floor((y + half) * k); return a >= 0 && b >= 0 && a < n && b < n && !!on[b * n + a]; };
}

/** Street furniture, tracks, walls and pavements. Everything here is on the map, except that a pavement's width is read off the ground cover. */
export function layStreet(s: StreetSite): Street {
  const { half, osm, cover } = s, near = (x: number, y: number) => Math.abs(x) < half - 1 && Math.abs(y) < half - 1, all = [s.road, ...s.sides], cells = new Map<string, [number, number][]>(), C = 14;
  all.forEach((r, k) => { for (let i = 0; i < r.n; i++) { const q = `${Math.floor(r.x[i] / C)}/${Math.floor(r.y[i] / C)}`; (cells.get(q) ?? cells.set(q, []).get(q)!).push([k, i]); } });
  /** Closest point of any drawn road, looked for within two cells */
  const road = (x: number, y: number): { k: number; i: number; d: number } | null => { let b: { k: number; i: number; d: number } | null = null; for (let u = -2; u < 3; u++) for (let v = -2; v < 3; v++) for (const [k, i] of cells.get(`${Math.floor(x / C) + u}/${Math.floor(y / C) + v}`) ?? []) { const d = Math.hypot(all[k].x[i] - x, all[k].y[i] - y); if (!b || d < b.d) b = { k, i, d }; } return b; };
  /** Off the paving, beside it if the map puts it on the line itself */
  const beside = (x: number, y: number, gap: number): P2 | null => { const e = Math.min(s.edge(x, y), s.sideEdge(x, y)); if (e >= gap) return [x, y]; const r = road(x, y); if (!r) return null; const q = all[r.k], a = q.hdg[r.i], side = -(x - q.x[r.i]) * Math.sin(a) + (y - q.y[r.i]) * Math.cos(a) >= 0 ? 1 : -1, d = side * (q.hw[r.i] + gap); const p: P2 = [q.x[r.i] - Math.sin(a) * d, q.y[r.i] + Math.cos(a) * d]; return Math.min(s.edge(...p), s.sideEdge(...p)) > gap * 0.5 ? p : null; };
  const facing = (x: number, y: number) => { const r = road(x, y); return r ? Math.atan2(all[r.k].y[r.i] - y, all[r.k].x[r.i] - x) : 0; };
  const out: Street = { lamps: [], signals: [], signs: [], bollards: [], benches: [], bins: [], pylons: [], poles: [], zebras: [], tracks: [], lines: [], wires: [], water: [], pavements: [] }, put = (l: Stand[], x: number, y: number, h: number, gap = 0.35) => { const p = beside(x, y, gap); if (p && cover.at(...p) !== 4) l.push({ x: p[0], y: p[1], a: facing(...p), h }); };

  // which way the traffic at a node runs, for what faces it
  const flow = new Map<number, { a: number; oneway: boolean }>(), wanted = new Set((osm.points ?? []).filter((p) => /^(traffic_signals|stop|give_way|crossing)$/.test(p.tags.highway ?? '')).map((p) => p.id)); for (const w of osm.ways) if (w.tags.highway && !/^(footway|path|steps|cycleway|pedestrian|corridor)$/.test(w.tags.highway)) w.nodes.forEach((n, i) => { if (!wanted.has(n) || w.pts.length < 2) return; const a = w.pts[Math.max(0, i - 1)], b = w.pts[Math.min(w.pts.length - 1, i + 1)]; flow.set(n, { a: Math.atan2(b[1] - a[1], b[0] - a[0]), oneway: w.tags.oneway === 'yes' || w.tags.junction === 'roundabout' }); });
  const atLine = (p: { id: number; x: number; y: number; tags: Record<string, string> }, dir: string | undefined, f: (x: number, y: number, a: number) => void) => { const q = flow.get(p.id), r = road(p.x, p.y); if (!q || !r || r.d > 6) return; const w = all[r.k].hw[r.i] + 0.7, sides = dir === 'backward' ? [-1] : dir === 'forward' || q.oneway ? [1] : [1, -1]; for (const d of sides) { const a = d > 0 ? q.a : q.a + Math.PI, k = (s.right ? -1 : 1) * w, x = p.x - Math.sin(a) * k, y = p.y + Math.cos(a) * k; if (Math.min(s.edge(x, y), s.sideEdge(x, y)) > 0.25 && cover.at(x, y) !== 4) f(x, y, a + Math.PI); } };
  for (const p of osm.points ?? []) { if (!near(p.x, p.y)) continue; const t = p.tags;
    if (t.highway === 'street_lamp') put(out.lamps, p.x, p.y, num(t.height) || (cover.inTown(p.x, p.y) ? 6.5 : 7.5)); else if (t.highway === 'traffic_signals') atLine(p, t['traffic_signals:direction'], (x, y, a) => out.signals.push({ x, y, a, h: 3.3 }));
    else if (t.highway === 'stop' || t.highway === 'give_way') atLine(p, t.direction, (x, y, a) => out.signs.push({ x, y, a, h: 2.4, kind: t.highway === 'stop' ? 'stop' : 'yield' })); else if (t.highway === 'bus_stop' || t.public_transport === 'platform') { const q = beside(p.x, p.y, 0.6); if (q) out.signs.push({ x: q[0], y: q[1], a: facing(...q) + Math.PI / 2, h: 2.7, kind: 'bus' }); }
    else if (t.barrier === 'bollard') { const h = num(t.height) || 0.95; if (s.edge(p.x, p.y) > 0.1) out.bollards.push({ x: p.x, y: p.y, a: 0, h: h > 2 ? 1 : h }); } else if (t.amenity === 'bench') put(out.benches, p.x, p.y, 0.85, 0.8); else if (t.amenity === 'waste_basket') put(out.bins, p.x, p.y, 0.95, 0.4);
    if (t.highway === 'crossing' && !/unmarked|no/.test(t.crossing ?? '') && !/^no$/.test(t['crossing:markings'] ?? '')) { const r = road(p.x, p.y); if (r && r.d < 4 && r.i > 3 && r.i < all[r.k].n - 4) out.zebras.push({ road: all[r.k], main: r.k === 0, i: r.i }); }
  }
  // power lines hang between the poles that are on the map
  const post = new Map((osm.points ?? []).filter((p) => /^(tower|pole|portal)$/.test(p.tags.power ?? '')).map((p) => [p.id, p])), stood = new Map<number, Stand>(); for (const w of osm.ways) if (/^(line|minor_line)$/.test(w.tags.power ?? '')) { let last: Stand | null = null; w.nodes.forEach((n, i) => { const p = post.get(n); if (!p) return; const big = p.tags.power !== 'pole', a = w.pts[Math.max(0, i - 1)], b = w.pts[Math.min(w.pts.length - 1, i + 1)], q: Stand = stood.get(n) ?? { x: p.x, y: p.y, a: Math.atan2(b[1] - a[1], b[0] - a[0]), h: num(p.tags.height) || (big ? 28 : 9) }; if (!stood.has(n)) { stood.set(n, q); if (near(q.x, q.y)) (big ? out.pylons : out.poles).push(q); } if (last && near(last.x, last.y) && near(q.x, q.y)) out.wires.push({ a: last, b: q, sag: big ? 5 : 0.9, reach: big ? 4.2 : 0.8 }); last = q; }); }

  for (const w of osm.ways) { const t = w.tags, under = t.tunnel === 'yes' || t.tunnel === 'building_passage' || +(t.layer ?? 0) < 0 || t.covered === 'yes' || t.bridge === 'yes';
    if (/^(tram|rail|light_rail|narrow_gauge)$/.test(t.railway ?? '') && !under) { let run: P2[] = []; const flush = () => { if (run.length > 2) out.tracks.push({ pts: run, street: t.railway === 'tram' || t.embedded === 'yes', wire: /contact_line|yes/.test(t.electrified ?? '') }); run = []; }; for (const p of stepped(w.pts, 1.5)) if (near(...p) && cover.at(...p) !== 4) run.push(p); else flush(); flush(); }
    const kind: Barrier | null = /^(wall|city_wall)$/.test(t.barrier ?? '') ? 'wall' : t.barrier === 'retaining_wall' ? 'retaining' : /^(fence|railing|handrail)$/.test(t.barrier ?? '') && !/^(hedge)$/.test(t.fence_type ?? '') ? 'fence' : null; if (!kind || +(t.layer ?? 0) < 0) continue;
    // the survey knows how high a wall is; a fence is too thin for it to see
    const line = stepped(w.pts, 1), seen: number[] = []; if (kind === 'wall' && s.survey && s.survey.source !== 'world') { const n = s.survey.n, k = n / (2 * half); for (const [x, y] of line) { const i = Math.floor((x + half) * k), j = Math.floor((half - y) * k); if (i > 0 && j > 0 && i < n - 1 && j < n - 1) { const c = j * n + i, v = Math.max(s.survey.h[c], s.survey.h[c + 1], s.survey.h[c - 1], s.survey.h[c + n], s.survey.h[c - n]); if (v > 0.5 && v < 7 && cover.kind[c] !== 4) seen.push(v); } } } seen.sort((a, b) => a - b);
    const h = Math.min(12, num(t.height) || (seen.length > line.length * 0.5 ? seen[seen.length >> 1] : kind === 'fence' ? 1.3 : kind === 'retaining' ? 1 : t.barrier === 'city_wall' ? 5 : 1.8)); let run: P2[] = []; const flush = () => { if (run.length > 1) out.lines.push({ kind, pts: run, h }); run = []; }; for (const p of line) if (near(...p) && s.edge(...p) > 0.25 && s.sideEdge(...p) > 0.15) run.push(p); else flush(); flush(); }
  out.water = osm.areas.filter((a) => !a.partial && (a.tags.natural === 'water' || a.tags.waterway === 'riverbank' || a.tags.leisure === 'swimming_pool' || a.tags.amenity === 'fountain') && a.outer.some((r) => r.some((p) => near(...p))));

  // rails stay in the open: no pavement is laid over them
  const railed = new Set<string>(), rail = (x: number, y: number) => `${Math.round(x * 2)}/${Math.round(y * 2)}`; for (const t of out.tracks) for (const [x, y] of stepped(t.pts, 0.5)) for (let v = -1; v <= 1; v += 0.5) for (let u = -1; u <= 1; u += 0.5) if (u * u + v * v < 1.1) railed.add(rail(x + u, y + v));
  // pavements: paved ground beside a road in town, as wide as it is paved, up to a usual width
  const barred = new Map<RoadPath, number[]>(); for (const z of out.zebras) (barred.get(z.road) ?? barred.set(z.road, []).get(z.road)!).push(z.i);
  all.forEach((r, k) => { for (const side of [1, -1] as const) { const w = new Float32Array(r.n), low = new Float32Array(r.n), other = (x: number, y: number) => (k ? Math.min(s.edge(x, y), apart(all, k, x, y, cells, C)) : s.sideEdge(x, y));
      for (let i = 0; i < r.n; i++) { const nx = -Math.sin(r.hdg[i]) * side, ny = Math.cos(r.hdg[i]) * side; let d = 0.35, wall = false; for (; d <= 4.8; d += 0.25) { const x = r.x[i] + nx * (r.hw[i] + d), y = r.y[i] + ny * (r.hw[i] + d); if (!near(x, y) || !cover.inTown(x, y) || other(x, y) < 0.3 || railed.has(rail(x, y))) break; const c = cover.at(x, y); if (c === 4) wall = true; if (c !== 2 && !(c === 3 && d < 1)) break; } /* up to a wall that stands close and a little into it, otherwise a usual width */ w[i] = d > 0.8 ? (wall ? d + 0.35 : Math.min(3, d - 0.1)) : 0; }
      // stubs vanish, and the edge runs evenly: the pavement narrows ahead of a tight spot and widens after it, never past what is paved
      for (let i = 0, a = -1; i <= r.n; i++) { if (i < r.n && w[i]) { if (a < 0) a = i; } else if (a >= 0) { if ((i - a) * r.ds < 10) w.fill(0, a, i); else even(w, a, i, Math.max(1, Math.round(2 / r.ds)), r.ds); a = -1; } }
      for (const z of barred.get(r) ?? []) for (let i = Math.max(0, z - Math.ceil(4 / r.ds)); i <= Math.min(r.n - 1, z + Math.ceil(4 / r.ds)); i++) low[i] = Math.max(low[i], Math.min(1, Math.max(0, (3.6 - Math.abs(i - z) * r.ds) / 1.2))); if (w.some((v) => v > 0)) out.pavements.push({ road: r, main: !k, side, width: w, low }); } });
  if (s.fronts) {
    const n = s.survey?.n ?? Math.round(half * 4), g = { n, half }, k = n / (2 * half), land = gardens(g, osm.areas, s.survey), cell = (x: number, y: number) => { const i = Math.floor((x + half) * k), j = Math.floor((half - y) * k); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; }, green = s.survey?.green, h = s.survey?.h;
    const known = new Set<string>(), K = 4, spot = (x: number, y: number) => `${Math.floor(x / K)}/${Math.floor(y / K)}`; for (const w of osm.ways) if (/^(fence|wall|hedge|city_wall|railing|retaining_wall|guard_rail)$/.test(w.tags.barrier ?? '')) for (const [x, y] of stepped(w.pts, 3)) for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) known.add(spot(x + u * K, y + v * K));
    out.lines.push(...frontFences({ roads: s.fronts.roads, pavements: out.pavements, where: s.fronts.where, land: { homes: land.homes, on: (x, y) => { const c = cell(x, y); return c >= 0 && !!land.on[c]; } }, other: (r, x, y) => apart(all, all.indexOf(r), x, y, cells, C), mapped: (x, y) => known.has(spot(x, y)),
      // under a crown nobody knows the ground, and a fence does not end there
      open: (x, y) => { if (!near(x, y) || railed.has(rail(x, y))) return true; const q = cover.at(x, y), c = cell(x, y); return q === 4 || q === 3 || q === 5 || q === 6 || (q === 2 && !(c >= 0 && h && green && h[c] > 1.5 && green[c] > 0.05)); } }));
  }
  return out;
}
/** Evens out the widths from `a` to `b` without raising any: they change by a quarter of a metre per metre at most, and small steps are rounded off over `m` points to each side. */
function even(w: Float32Array, a: number, b: number, m: number, ds: number) {
  for (let i = a + 1; i < b; i++) w[i] = Math.min(w[i], w[i - 1] + 0.25 * ds); for (let i = b - 2; i >= a; i--) w[i] = Math.min(w[i], w[i + 1] + 0.25 * ds);
  const from = (i: number) => Math.max(a, i - m), to = (i: number) => Math.min(b - 1, i + m), low = w.slice(); for (let i = a; i < b; i++) for (let j = from(i); j <= to(i); j++) low[i] = Math.min(low[i], w[j]); for (let i = a; i < b; i++) { let t = 0; for (let j = from(i); j <= to(i); j++) t += low[j]; w[i] = t / (to(i) - from(i) + 1); }
}
/** Metres to the edge of the nearest road other than number `k`. */
function apart(all: RoadPath[], k: number, x: number, y: number, cells: Map<string, [number, number][]>, C: number): number { let b = 99; for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const [q, i] of cells.get(`${Math.floor(x / C) + u}/${Math.floor(y / C) + v}`) ?? []) if (q !== k) b = Math.min(b, Math.hypot(all[q].x[i] - x, all[q].y[i] - y) - all[q].hw[i]); return b; }
