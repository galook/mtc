import * as maplibregl from 'maplibre-gl';
import { onMap, type Bend } from './bend';

const ID = 'chosen', feature = (c: [number, number][]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: c } });
let want: Bend | null = null;
/** Draws the chosen bend on the map in the colours the map uses for the turn under the pointer. Nothing chosen clears it. */
export function drawChosen(m: maplibregl.Map, b: Bend | null) {
  want = b; const line = feature(b ? onMap(b) : []), old = m.getSource(ID) as maplibregl.GeoJSONSource | undefined; if (old) { old.setData(line); return; } if (!b) return;
  if (!m.isStyleLoaded()) { m.once('idle', () => drawChosen(m, want)); return; }
  m.addSource(ID, { type: 'geojson', data: line }); const base = { type: 'line' as const, source: ID, layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const } };
  m.addLayer({ ...base, id: 'chosen-edge', paint: { 'line-color': '#fff', 'line-width': 9 } }); m.addLayer({ ...base, id: 'chosen', paint: { 'line-color': '#e07f1f', 'line-width': 5 } });
}
/** Moves the map so that the bend fills a good part of it. */
export function flyToBend(m: maplibregl.Map, b: Bend) {
  const box = new maplibregl.LngLatBounds(); for (const p of onMap(b)) box.extend(p); const { clientWidth: w, clientHeight: h } = m.getContainer(); m.fitBounds(box, { padding: Math.min(w, h) * 0.22, maxZoom: 17, duration: 1800 });
}
