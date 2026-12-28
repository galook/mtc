import * as maplibregl from 'maplibre-gl'; import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { h, icon } from './dom';
import { PASSES } from './places';
import { Cards } from './cards';
import { drawChosen, flyToBend } from './chosen';
import { Frame, type Osm } from '../world/geo'; import { driveSide } from '../world/sides'; import { loadTiles } from '../world/tiles'; import { describe, pickTurn, type Hint, type Turn } from '../world/turns';

maplibregl.setWorkerUrl(workerUrl);
/** Map zoom from which single turns can be told apart. */
const CLOSE = 11.5;
const ASK = 'Pick any turn on the map, or start from one of these.';
interface Found { t: Turn; lat: number; lon: number; line: [number, number][]; /** further away than the pointer reaches */ far: boolean }
/** Map where the rider picks a turn: the one under the pointer lights up, a click rides it. */
export class Picker {
  el: HTMLElement; private map: maplibregl.Map | null = null; private mark: maplibregl.Marker | null = null; private at: [number, number] | null = null; private go: HTMLButtonElement; private note: HTMLElement; private holder: HTMLElement; private hint: Hint | undefined; private tip = h('div', { class: 'turn-tip', hidden: true }); private blocks = new Map<string, Promise<{ f: Frame; osm: Osm }>>(); private shown = ''; private turn = 0;
  private cards: Cards;
  /** `rider` is the choice of who rides. */
  constructor(private choose: (lat: number, lon: number, hint?: Hint) => void, rider: HTMLElement) {
    this.cards = new Cards({ pick: (b, name) => { this.select(b.lat, b.lon, name, b.hint); if (this.map) flyToBend(this.map, b); }, ride: (b) => this.choose(b.lat, b.lon, b.hint) });
    this.holder = h('div', { class: 'map' }); this.go = h('button', { class: 'primary', type: 'button', disabled: true, onclick: () => this.at && this.choose(...this.at, this.hint) }, 'Ride this turn'); this.note = h('p', { class: 'note', 'aria-live': 'polite' }, ASK);
    const box = h('input', { type: 'search', placeholder: 'Town, pass or road', 'aria-label': 'Search the map', autocomplete: 'off' }), hits = h('div', { class: 'hits' }); let timer = 0, turn = 0, /** Enter was pressed before the answer came */ first = false; const found = () => [...hits.querySelectorAll<HTMLElement>('.place')];
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const [a] = found(); if (a) a.click(); else first = box.value.trim().length > 2; } else if (e.key === 'ArrowDown' && found().length) { e.preventDefault(); found()[0].focus(); } else if (e.key === 'Escape') { hits.replaceChildren(); first = false; } });
    hits.addEventListener('keydown', (e) => { const l = found(), i = l.indexOf(e.target as HTMLElement); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (e.key === 'ArrowDown' ? l[i + 1] ?? l[i] : l[i - 1] ?? box).focus(); } else if (e.key === 'Escape') { hits.replaceChildren(); box.focus(); } });
    box.addEventListener('input', () => { first = false; clearTimeout(timer); turn++; const q = box.value.trim(); if (q.length < 3) { hits.replaceChildren(); return; } timer = window.setTimeout(async () => { const me = ++turn; try { const r = await fetch(`/geo/search?q=${encodeURIComponent(q)}${this.near()}`), j = await r.json(); if (me !== turn) return; const rows = (j.features ?? []).map((f: any) => { const p = f.properties, [lon, lat] = f.geometry.coordinates; return h('button', { type: 'button', class: 'place', onclick: () => { hits.replaceChildren(); box.value = p.name ?? ''; this.map?.flyTo({ center: [lon, lat], zoom: 15, duration: 1600 }); } }, h('span', {}, p.name ?? 'Unnamed'), h('small', {}, [p.state, p.country].filter(Boolean).join(', '))); }); hits.replaceChildren(...(rows.length ? rows : [h('p', { class: 'note' }, 'Nothing found with that name')])); if (first) { first = false; rows[0]?.click(); } } catch { if (me === turn) hits.replaceChildren(h('p', { class: 'note' }, 'Search is not answering right now')); } }, 320); });
    const list = this.cards.el;
    this.el = h('section', { class: 'picker' }, h('aside', {}, h('header', {}, h('div', { class: 'brand' }, h('i', { class: 'post' }), 'Turn simulator'), h('h1', {}, 'Pick a real turn and ride it on an R 1200 GS'), h('label', { class: 'search' }, icon('search'), box), hits, h('div', { class: 'rider' }, h('span', { 'aria-hidden': 'true' }, 'Who rides'), rider), this.note), list, h('footer', {}, this.go, h('p', { class: 'note' }, 'The road shape, slope and scenery come from maps, terrain surveys and aerial photos. It is a physics model, so don’t use it to judge a safe speed on a real road.'))), this.holder);
  }
  /** Which part of the world the map shows, to the nearest degree, so that of many places with one name those close by come first. */
  private near() { const c = this.map?.getCenter().wrap(); return c ? `&near=${Math.round(c.lat)},${Math.round(c.lng)}` : ''; }
  open(at?: [number, number]) {
    this.cards.refresh();
    this.el.hidden = false; this.shown = ''; this.tip.hidden = true; this.say(ASK); if (this.map) { this.map.resize(); (this.map.getSource('turn') as maplibregl.GeoJSONSource | undefined)?.setData(line([])); if (at) this.map.jumpTo({ center: [at[1], at[0]] }); return; }
    const m = (this.map = new maplibregl.Map({ container: this.holder, style: 'https://tiles.openfreemap.org/styles/liberty', center: at ? [at[1], at[0]] : [9.6, 46.75], zoom: at ? 15 : 7.1, maxPitch: 0, dragRotate: false, attributionControl: { compact: false } })); m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => { try { m.addSource('relief', { type: 'raster-dem', tiles: [`${location.origin}/geo/tile/dem/{z}/{x}/{y}`], tileSize: 512, encoding: 'terrarium', maxzoom: 12 }); const first = m.getStyle().layers.find((l) => l.type === 'line')?.id; m.addLayer({ id: 'relief', type: 'hillshade', source: 'relief', paint: { 'hillshade-exaggeration': 0.42, 'hillshade-shadow-color': '#4a4438' } }, first); } catch { /* relief is a nicety */ } });
    for (const p of PASSES) for (const b of p.bends) { const d = h('button', { class: 'dot', type: 'button', 'aria-label': `Bend on ${p.name}`, onclick: (e: Event) => { e.stopPropagation(); if (m.getZoom() < CLOSE) { this.select(b[0], b[1], p.name); m.flyTo({ center: [b[1], b[0]], zoom: 15.2, duration: 1600 }); } else this.choose(b[0], b[1]); } }); new maplibregl.Marker({ element: d }).setLngLat([b[1], b[0]]).addTo(m); }
    m.on('load', () => { m.addSource('turn', { type: 'geojson', data: line([]) }); const base = { type: 'line' as const, source: 'turn', layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const } }; m.addLayer({ ...base, id: 'turn-edge', paint: { 'line-color': '#fff', 'line-width': 9 } }); m.addLayer({ ...base, id: 'turn', paint: { 'line-color': '#e07f1f', 'line-width': 5 } }); });
    this.holder.append(this.tip); let wait = 0, last: maplibregl.LngLat | null = null;
    // light up the turn under the pointer
    const look = async () => { wait = 0; const p = last; if (!p || m.isMoving()) return; if (m.getZoom() < CLOSE) { this.show(null); return; } const me = ++this.turn, f = await this.find(p.lat, p.lng).catch(() => null); if (me === this.turn && !this.el.hidden) this.show(f && !f.far ? f : null); };
    m.on('mousemove', (e) => { last = e.lngLat; if (!wait) wait = window.setTimeout(look, 40); }); m.on('mouseout', () => { last = null; this.turn++; this.show(null); }); m.on('movestart', () => { this.tip.hidden = true; }); m.on('moveend', () => { if (last && !wait) wait = window.setTimeout(look, 40); });
    m.on('click', (e) => this.click(e.lngLat.lat, e.lngLat.lng));
  }
  /** The turn nearest a place on the map, from the same tiles the map is drawn with. */
  private async find(lat: number, lon: number): Promise<Found | null> {
    const S = 0.006, W = S / Math.max(0.2, Math.cos((lat * Math.PI) / 180)), i = Math.floor(lat / S), j = Math.floor(lon / W), k = `${i}/${j}/${W.toFixed(4)}`; let b = this.blocks.get(k);
    if (!b) { const f = new Frame((i + 0.5) * S, (j + 0.5) * W); if (this.blocks.size > 40) this.blocks.delete(this.blocks.keys().next().value!); b = loadTiles(f, 560, undefined, false).then((osm) => ({ f, osm })); b.catch(() => this.blocks.delete(k)); this.blocks.set(k, b); }
    const { f, osm } = await b, [x, y] = f.toLocal(lat, lon), px = (78271.5 * Math.cos((lat * Math.PI) / 180)) / 2 ** this.map!.getZoom(), reach = Math.max(12, Math.min(150, px * 16)), t = pickTurn(osm.ways, x, y, reach, { side: driveSide(lat, lon), length: 170 }); if (!t) return null;
    const [la, lo] = f.toLatLon(...t.at); return { t, lat: la, lon: lo, line: t.show.map((p) => { const q = f.toLatLon(...p); return [q[1], q[0]]; }), far: t.kind === 'straight' || t.dist > reach + 4 };
  }
  private show(f: Found | null) {
    const m = this.map!, key = f ? `${f.lat.toFixed(5)},${f.lon.toFixed(5)},${f.t.from.toFixed(1)}` : ''; m.getCanvas().style.cursor = f ? 'pointer' : ''; if (key === this.shown && this.tip.hidden === !f) return; this.shown = key;
    (m.getSource('turn') as maplibregl.GeoJSONSource | undefined)?.setData(line(f?.line ?? [])); this.tip.hidden = !f; if (!f) return; const ys = f.line.map((p) => m.project(p)), top = Math.min(...ys.map((p) => p.y)), x = ys.reduce((s, p) => s + p.x, 0) / ys.length; this.tip.textContent = describe(f.t); this.tip.style.transform = `translate(${Math.max(80, Math.min(this.holder.clientWidth - 80, x)).toFixed(0)}px, ${(top > 48 ? top - 12 : Math.max(...ys.map((p) => p.y)) + 44).toFixed(0)}px) translate(-50%, -100%)`;
  }
  /** One click is enough: it rides the turn, or says why it cannot. */
  private async click(lat: number, lon: number) {
    const m = this.map!; if (m.getZoom() < CLOSE) { m.flyTo({ center: [lon, lat], zoom: 14.5, duration: 1100 }); this.say('Zoomed in. Now pick the turn you want.'); return; }
    this.turn++; let f: Found | null; const slow = setTimeout(() => this.say('Reading the roads here.'), 300); try { f = await this.find(lat, lon); } catch { this.say('The map did not load here. Try again in a moment.', true); return; } finally { clearTimeout(slow); }
    if (!f) { this.say('No road there. Pick a turn on a road.'); return; } if (f.t.kind === 'straight') { this.say('That road is straight here. Pick a turn.'); return; } const hint = { from: f.t.from, to: f.t.to }; this.show(f);
    if (f.far) { this.select(f.lat, f.lon, 'Nearest turn', hint); this.say(`That part is straight. The nearest turn is marked: ${describe(f.t)}.`); return; }
    this.mark?.remove(); this.mark = null; this.choose(f.lat, f.lon, hint);
  }
  select(lat: number, lon: number, name: string, hint?: Hint) { this.at = [lat, lon]; this.hint = hint; this.go.disabled = false; this.say(name, false, false); const b = this.cards.mark({ lat, lon, hint }); if (!this.map) return; drawChosen(this.map, b); this.mark ??= new maplibregl.Marker({ color: '#e07f1f' }).setLngLat([lon, lat]).addTo(this.map); this.mark.setLngLat([lon, lat]); }
  /** On a phone the line can be scrolled out of sight; `show` brings it back. */
  say(t: string, bad = false, show = true) { this.note.textContent = t; this.note.classList.toggle('bad', bad); if (show) this.note.scrollIntoView({ block: 'nearest' }); }
  close() { this.el.hidden = true; }
}
const line = (c: [number, number][]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: c } });
