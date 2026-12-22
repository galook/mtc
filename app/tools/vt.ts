import * as V from '@mapbox/vector-tile'; import * as P from 'pbf';
const [lat, lon] = [Number(process.argv[2]), Number(process.argv[3])], n = 2 ** 14, x = Math.floor(((lon + 180) / 360) * n), y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
const tj = await (await fetch('https://tiles.openfreemap.org/planet', { headers: { 'User-Agent': 'turn-sim/0.1' } })).json(), url = tj.tiles[0].replace('{z}', '14').replace('{x}', String(x)).replace('{y}', String(y)), b = new Uint8Array(await (await fetch(url, { headers: { 'User-Agent': 'turn-sim/0.1' } })).arrayBuffer());
const Pb: any = (P as any).PbfReader ?? (P as any).default, t = new V.VectorTile(new Pb(b)); console.log(url, b.length, Object.entries(t.layers).map(([k, l]) => `${k}:${l.length}/${l.extent}`).join(' '));
const l = t.layers.transportation, seen = new Map<string, number>(), cls: Record<string, number> = {}; let ends = 0, lone = 0; const E: string[] = [];
for (let i = 0; i < l.length; i++) { const f = l.feature(i), p: any = f.properties; const k = `${p.class}/${p.subclass ?? ''}/${p.surface ?? ''}/${p.brunnel ?? ''}/ow${p.oneway ?? 0}/r${p.ramp ?? 0}`; cls[k] = (cls[k] ?? 0) + 1; for (const g of f.loadGeometry()) { for (const q of g) seen.set(`${q.x},${q.y}`, (seen.get(`${q.x},${q.y}`) ?? 0) + 1); for (const q of [g[0], g[g.length - 1]]) if (q.x > 0 && q.y > 0 && q.x < 4096 && q.y < 4096) E.push(`${q.x},${q.y}`); } }
for (const e of E) { ends++; if (seen.get(e) === 1) lone++; }
console.log(cls); console.log('line ends inside', ends, 'touching nothing', lone);
