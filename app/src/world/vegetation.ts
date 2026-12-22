import { findPlants, loadCanopy, crown } from './canopy';
import { inArea } from './geo';
import type { Ground } from './ground';
import { NEAR, type Place } from './place';

export interface Plant { x: number; y: number; /** Height and crown radius in metres */ h: number; r: number; kind: 'conifer' | 'broadleaf' | 'bush'; source: 'measured' | 'mapped' | 'estimated' }
export interface Vegetation { plants: Plant[]; /** Line for the picture credits, if a survey was used */ credit: string }

const rng = (seed: number) => { let s = seed | 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822519); s = Math.imul(s ^ (s >>> 13), 3266489917); s ^= s >>> 16; return (s >>> 0) / 4294967296; }; };

/** Where trees and bushes stand: measured heights where a survey answers, otherwise judged from the map and the photo. */
export async function placePlants(place: Place, gr: Ground): Promise<Vegetation> {
  const N = 560, half = NEAR, cell = (2 * half) / N, small = new OffscreenCanvas(N, N), sg = small.getContext('2d', { willReadFrequently: true })!; sg.imageSmoothingQuality = 'high'; sg.drawImage(place.near.canvas, 0, 0, N, N); const px = sg.getImageData(0, 0, N, N).data, wood = new OffscreenCanvas(N, N), wg = wood.getContext('2d', { willReadFrequently: true })!; wg.fillStyle = '#000'; wg.fillRect(0, 0, N, N);
  // red: woodland, green: 255 conifer, 128 unknown, 0 broadleaf, blue: scrub
  for (const a of place.osm.areas) { const t = a.tags, forest = t.natural === 'wood' || t.landuse === 'forest'; if (!forest && t.natural !== 'scrub' && t.natural !== 'heath') continue; wg.fillStyle = !forest ? '#0000ff' : t.leaf_type === 'broadleaved' ? '#ff0000' : t.leaf_type === 'needleleaved' ? '#ffff00' : '#ff8000'; wg.beginPath(); for (const ring of [...a.outer, ...a.inner]) { ring.forEach((p, i) => { const u = (p[0] + half) / cell, v = (half - p[1]) / cell; i ? wg.lineTo(u, v) : wg.moveTo(u, v); }); wg.closePath(); } wg.fill('evenodd'); }
  const wd = wg.getImageData(0, 0, N, N).data, R = rng(77), builds = place.osm.areas.filter((a) => a.tags.building), at = (x: number, y: number) => { const u = Math.max(0, Math.min(N - 1, ((x + half) / cell) | 0)), v = Math.max(0, Math.min(N - 1, ((half - y) / cell) | 0)); return (v * N + u) * 4; };
  const partial = place.osm.areas.find((a) => a.partial && (a.tags.natural === 'wood' || a.tags.landuse === 'forest')), lat = place.frame.lat, usual = partial?.tags.leaf_type === 'needleleaved' ? 0.95 : partial?.tags.leaf_type === 'broadleaved' ? 0.06 : place.altitude > 850 || lat > 55 ? 0.82 : lat < 44 ? 0.3 : 0.4;
  const free = (x: number, y: number, trunk: number) => { const e = gr.edge(x, y); if (e && e.e < trunk) return false; if (gr.sideEdge(x, y) < trunk) return false; return !builds.some((b) => b.outer[0]?.length && Math.abs(b.outer[0][0][0] - x) < 60 && inArea(b, x, y)); };
  /** Stands of one kind, not a tree-by-tree lottery. */
  const patch = (x: number, y: number) => 0.5 + 0.28 * Math.sin(x * 0.031 + 1.7 * Math.sin(y * 0.017)) + 0.22 * Math.sin(y * 0.043 + 2.1 * Math.sin(x * 0.023)), kindOf = (x: number, y: number, h: number): Plant['kind'] => { if (h < 3.2) return 'bush'; const i = at(x, y), p = wd[i] > 128 ? (wd[i + 1] > 200 ? 0.96 : wd[i + 1] < 60 ? 0.05 : usual) : usual; return patch(x, y) * 0.75 + R() * 0.25 < p ? 'conifer' : h < 6 && place.altitude > 1400 ? 'bush' : 'broadleaf'; };
  const survey = await loadCanopy(place.frame, half);
  if (survey) {
    const road = place.road, away = (x: number, y: number) => { let b = 1e9; for (let i = 0; i < road.n; i += 8) b = Math.min(b, Math.hypot(x - road.x[i], y - road.y[i])); return b; }, plants: Plant[] = [];
    for (const p of findPlants(survey, half - 2, R)) { if (p.h < 4) { const d = away(p.x, p.y); if (d > (p.h < 1.6 ? 70 : p.h < 2.6 ? 130 : 220)) continue; } if (!free(p.x, p.y, p.h < 3.2 ? 0.5 + p.r * 0.8 : 1.3)) continue; const kind = kindOf(p.x, p.y, p.h); plants.push({ ...p, r: kind === 'broadleaf' ? p.r * 1.35 : p.r, kind, source: 'measured' }); }
    return { plants, credit: survey.credit };
  }
  // no survey: dark and green in the photo, or mapped as woodland
  const plants: Plant[] = [], step = 2.9, fine = place.near.res < 1, lum = (i: number) => (px[i] + px[i + 1] + px[i + 2]) / 3, rough = (x: number, y: number) => { let s = 0, q = 0; for (let k = 0; k < 9; k++) { const l = lum(at(x + ((k % 3) - 1) * 2, y + (((k / 3) | 0) - 1) * 2)); s += l; q += l * l; } return Math.sqrt(Math.max(0, q / 9 - (s / 9) ** 2)); };
  for (let gy = -half + 2; gy < half - 2; gy += step) for (let gx = -half + 2; gx < half - 2; gx += step) {
    const x = gx + (R() - 0.5) * step * 0.95, y = gy + (R() - 0.5) * step * 0.95, i = at(x, y), l = lum(i), green = px[i + 1] - Math.max(px[i], px[i + 2]), forest = wd[i] > 128, scrub = wd[i + 2] > 128, r1 = R(), r2 = R(), r3 = R(); let tree = false, bush = false;
    if (forest) tree = l < 118 && (green > -6 || !fine) && r1 < 0.6; else if (scrub) bush = l < 118 && green > -5 && r1 < 0.96; else if (fine && partial) tree = l < 84 && rough(x, y) > 3.5 && px[i] < px[i + 1] + 8 && r1 < 0.72; else if (fine && l < 74 && green >= 0 && rough(x, y) > 5 && r1 < 0.8) { tree = r2 < 0.4 && r1 < 0.45; bush = !tree; }
    if (!tree && !bush) continue; if (Math.hypot(gr.raster.at(x + 2, y) - gr.raster.at(x - 2, y), gr.raster.at(x, y + 2) - gr.raster.at(x, y - 2)) / 4 > 1.5) continue; const h = bush ? 1.4 + r3 * 1.7 : ((partial ? 14 : 9) + r3 * 11) * (place.altitude > 1700 ? 0.6 : 1); if (!free(x, y, bush ? 0.5 + crown(h) * 0.8 : 1.6)) continue; plants.push({ x, y, h, r: crown(h), kind: bush ? 'bush' : kindOf(x, y, h), source: 'estimated' });
  }
  for (const [x, y] of place.osm.trees) if (Math.abs(x) < half && Math.abs(y) < half && free(x, y, 0.8)) { const h = 7 + R() * 5; plants.push({ x, y, h, r: crown(h) * 1.35, kind: 'broadleaf', source: 'mapped' }); }
  return { plants, credit: '' };
}
