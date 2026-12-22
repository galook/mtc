import { inArea, type OsmArea } from './geo';
import type { Place } from './place';

/** Tells whether a point in the air is inside a building, for cameras in narrow streets. Heights are the map's or a guess from the size. */
export function walls(place: Pick<Place, 'osm' | 'dem'>, cell = 24): (x: number, y: number, z: number) => boolean {
  const G = new Map<string, { a: OsmArea; top: number }[]>();
  for (const a of place.osm.areas) {
    const p = a.outer[0]; if (!a.tags.building || a.through || !p || p.length < 4) continue; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, g = -1e9; for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); g = Math.max(g, place.dem.height(x, y)); }
    const tall = parseFloat(a.tags.height ?? ''), lv = parseFloat(a.tags['building:levels'] ?? ''), b = { a, top: g + (tall > 2 ? tall : (lv > 0 ? lv : 3) * 2.9 + 3) }; if (x1 - x0 > 600 || y1 - y0 > 600) continue;
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) { const k = `${i}/${j}`, l = G.get(k); if (l) l.push(b); else G.set(k, [b]); }
  }
  return (x, y, z) => { const l = G.get(`${Math.floor(x / cell)}/${Math.floor(y / cell)}`); return !!l && l.some((b) => z < b.top && inArea(b.a, x, y)); };
}
