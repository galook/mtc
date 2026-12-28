import { MATERIALS, defaults, type Conditions, type Material, type Patch } from '../physics/conditions';
import { BIKE_FACTS } from '../physics/params';
import type { Place } from '../world/place';
import { h, how, icon, type How } from './dom';

export type Change = 'look' | 'ride' | 'both' | 'paint';
interface Slider { key: keyof Conditions; label: string; min: number; max: number; step: number; show: (v: number) => string; how: How; look?: boolean; ride?: boolean }
const clock = (v: number) => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`, compass = (v: number) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(v / 45) % 8], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const S: Record<string, Slider[]> = {
  road: [
    { key: 'water', label: 'Water on the road', min: 0, max: 5, step: 0.1, show: (v) => (v ? `${v.toFixed(1)} mm` : 'dry'), how: 'derived', look: true },
    { key: 'roughness', label: 'Bumps', min: 0, max: 3, step: 0.1, show: (v) => (v < 0.5 ? 'new surface' : v < 1.5 ? 'worn' : v < 2.4 ? 'rough' : 'broken up'), how: 'estimated' },
    { key: 'bankScale', label: 'Banking', min: -1, max: 2.5, step: 0.1, show: (v) => (Math.abs(v - 1) < 0.05 ? 'as surveyed' : v < -0.05 ? `reversed ${Math.abs(v).toFixed(1)}×` : `${v.toFixed(1)}×`), how: 'measured', look: true },
  ],
  weather: [
    { key: 'airT', label: 'Air temperature', min: -5, max: 40, step: 1, show: (v) => `${v} °C`, how: 'derived' }, { key: 'windSpeed', label: 'Wind', min: 0, max: 90, step: 1, show: (v) => `${v} km/h`, how: 'derived', look: true }, { key: 'windFrom', label: 'Wind from', min: 0, max: 359, step: 1, show: compass, how: 'derived', look: true }, { key: 'gust', label: 'Gusts', min: 0, max: 1, step: 0.05, show: (v) => `±${Math.round(v * 100)}%`, how: 'estimated' },
    { key: 'fog', label: 'Fog', min: 0, max: 1, step: 0.05, show: (v) => (v ? `${Math.round(v * 100)}%` : 'clear'), how: 'estimated', look: true, ride: false }, { key: 'hour', label: 'Time', min: 5, max: 22, step: 0.25, show: clock, how: 'derived', look: true, ride: false }, { key: 'month', label: 'Month', min: 1, max: 12, step: 1, show: (v) => MONTHS[v - 1], how: 'derived', look: true, ride: false },
  ],
  tyres: [
    { key: 'tyreT', label: 'Tyre temperature', min: 0, max: 100, step: 1, show: (v) => `${v} °C`, how: 'estimated' }, { key: 'pressure', label: 'Pressure', min: 1.2, max: 3.4, step: 0.1, show: (v) => `${v.toFixed(1)} bar`, how: 'estimated' }, { key: 'wear', label: 'Wear', min: 0, max: 1, step: 0.05, show: (v) => (v < 0.05 ? 'new' : `${Math.round(v * 100)}% worn`), how: 'estimated' },
  ],
  rider: [
    { key: 'maxLean', label: 'Lean the rider will use', min: 15, max: 48, step: 1, show: (v) => `${v}°`, how: 'derived' }, { key: 'hang', label: 'Hanging off', min: 0, max: 0.25, step: 0.01, show: (v) => (v < 0.01 ? 'sits centred' : `${Math.round(v * 100)} cm`), how: 'derived' }, { key: 'riderMass', label: 'Rider with kit', min: 45, max: 140, step: 1, show: (v) => `${v} kg`, how: 'derived' }, { key: 'luggage', label: 'Luggage', min: 0, max: 60, step: 1, show: (v) => (v ? `${v} kg` : 'none'), how: 'estimated' },
  ],
};
const SCENES: [string, Partial<Conditions>][] = [
  ['Dry summer day', {}], ['Cold rain', { water: 0.8, airT: 7, roadT: 8, tyreT: 18, windSpeed: 22, gust: 0.4, hour: 16, month: 10 }], ['Foggy dawn', { fog: 0.45, water: 0.1, airT: 6, tyreT: 12, hour: 7, month: 9 }], ['Evening light', { hour: 20.1, month: 7, tyreT: 50 }], ['Storm wind', { windSpeed: 75, gust: 0.7 }], ['Two-up load', { riderMass: 85, luggage: 60, maxLean: 32 }],
];
/** What choosing a scene leaves alone, because it belongs to the road or was set on purpose. */
const KEPT = ['surface', 'traffic', 'patches', 'cornerSpeed', 'bankScale'] as const;
const kept = (c: Conditions) => Object.fromEntries(KEPT.map((k) => [k, c[k]])) as Partial<Conditions>;
/** Which scene the conditions are, if none of its numbers has been changed since. */
export const sceneOf = (c: Conditions): string | null => SCENES.find(([, o]) => { const all: Conditions = { ...defaults(), ...kept(c), ...o }; return (Object.keys(all) as (keyof Conditions)[]).every((k) => all[k] === c[k]); })?.[0] ?? null;
export const PAINTS: [string, string][] = [['Red', '#a3130f'], ['White', '#c9c9c4'], ['Blue', '#0f3f86'], ['Sand', '#8c7a55'], ['Black', '#0d0d0f'], ['Green', '#25392a']];

/** Everything the user can change. Each control tells the app whether it affects the picture, the ride or both. */
export class Panel {
  el = h('aside', { class: 'panel left', 'aria-label': 'Conditions' }); private sync: (() => void)[] = []; private patches = h('div', { class: 'patches' }); private scenes: HTMLElement; private facts = h('div'); private title = h('h2'); private sub = h('p', { class: 'note' }); bend: () => { length: number } = () => ({ length: 40 });
  private on: (w: Change) => void;
  constructor(public c: Conditions, on: (w: Change) => void, act: { map: () => void; flip: () => void; paint: (hex: string) => void }) {
    this.on = (w) => { this.mark(); on(w); };
    const slider = (d: Slider) => { const out = h('output'), i = h('input', { type: 'range', min: String(d.min), max: String(d.max), step: String(d.step), 'aria-label': d.label }), set = () => { const v = this.c[d.key] as number; i.value = String(v); out.textContent = d.show(v); i.setAttribute('aria-valuetext', d.show(v)); i.style.setProperty('--f', `${((v - d.min) / (d.max - d.min)) * 100}%`); }; i.addEventListener('input', () => { (this.c as any)[d.key] = Number(i.value); set(); this.on(d.look ? (d.ride === false ? 'look' : 'both') : 'ride'); }); this.sync.push(set); return h('label', { class: 'row' }, h('span', {}, d.label, how(d.how)), out, i); };
    const pick = (label: string, key: keyof Conditions, opts: [string, string][], w: Change, src?: (v: string) => How) => { const i = h('select', { 'aria-label': label, onchange: () => { (this.c as any)[key] = i.value; set(); this.on(w); } }, ...opts.map(([v, t]) => h('option', { value: v }, t))), mark = h('span'), set = () => { i.value = String(this.c[key]); mark.replaceChildren(how(src ? src(i.value) : 'estimated')); }; this.sync.push(set); return h('label', { class: 'row pick' }, h('span', {}, label, mark), i); };
    const check = (label: string, key: 'abs' | 'tc') => { const i = h('input', { type: 'checkbox', onchange: () => { this.c[key] = i.checked; this.on('ride'); } }); this.sync.push(() => (i.checked = this.c[key])); return h('label', { class: 'check' }, i, label); };
    const group = (t: string, open: boolean, ...k: Node[]) => h('details', { open }, h('summary', {}, t), h('div', { class: 'body' }, ...k));
    // speed: the rider's own choice or a fixed number
    const spd = h('input', { type: 'range', min: '15', max: '130', step: '1', 'aria-label': 'Speed in the bend' }), spo = h('output'), auto = h('input', { type: 'checkbox' }), setSpd = () => { auto.checked = !this.c.cornerSpeed; spd.classList.toggle('idle', auto.checked); if (this.c.cornerSpeed) spd.value = String(this.c.cornerSpeed); spo.textContent = this.c.cornerSpeed ? `${this.c.cornerSpeed} km/h` : 'rider decides'; spd.style.setProperty('--f', auto.checked ? '0%' : `${((Number(spd.value) - 15) / 115) * 100}%`); };
    spd.addEventListener('input', () => { this.c.cornerSpeed = Number(spd.value); setSpd(); this.on('ride'); }); auto.addEventListener('change', () => { this.c.cornerSpeed = auto.checked ? 0 : Number(spd.value); setSpd(); this.on('ride'); }); this.sync.push(setSpd);
    const speed = h('div', { class: 'speed' }, h('label', { class: 'row' }, h('span', {}, 'Speed in the bend'), spo, spd), h('label', { class: 'check' }, auto, 'Let the rider choose for the conditions'));
    const scenes = h('div', { class: 'chips' }, ...SCENES.map(([t, o]) => h('button', { type: 'button', onclick: () => { Object.assign(this.c, defaults(), kept(this.c), o); this.refresh(); this.on('both'); } }, t))); this.scenes = scenes;
    const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Paint' }, ...PAINTS.map(([n, x], i) => { const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(i === 0), 'aria-label': n, title: n, onclick: () => { for (const q of swatches.children as any) q.setAttribute('aria-checked', 'false'); b.setAttribute('aria-checked', 'true'); act.paint(x); } }); b.style.background = x; return b; }));
    const factRows = (l: { label: string; value: string; how: How }[]) => h('dl', {}, ...l.flatMap((f) => [h('dt', {}, f.label, how(f.how)), h('dd', {}, f.value)]));
    const mats = (Object.keys(MATERIALS) as Material[]).filter((m) => !['grass', 'paint', 'oil'].includes(m)).map((m) => [m, MATERIALS[m].label] as [string, string]);
    const add = (m: Material, t: string) => h('button', { type: 'button', onclick: () => { if (this.c.patches.length >= 6) return; this.c.patches.push({ s: NaN, d: 0, length: m === 'gravel' ? 5 : 3, width: m === 'gravel' ? 2 : 1.4, material: m }); this.on('both'); this.drawPatches(); } }, icon('plus'), t);
    this.el.append(h('header', {}, h('div', { class: 'head' }, this.title, h('button', { type: 'button', class: 'quiet', onclick: act.map }, icon('map'), 'Map')), this.sub, h('button', { type: 'button', class: 'quiet wide', onclick: act.flip }, icon('flip'), 'Ride it the other way')),
      h('div', { class: 'scroll' }, speed, h('h3', {}, 'Start from'), scenes,
        group('Road surface', true, pick('Surface', 'surface', mats, 'both', (v) => MATERIALS[v as Material].source), ...S.road.map(slider), h('h4', {}, 'Put something on the road'), h('div', { class: 'chips' }, add('gravel', 'Gravel'), add('oil', 'Diesel'), add('paint', 'Paint'), add('sett', 'Cobbles')), this.patches),
        group('Weather and light', true, ...S.weather.map(slider)), group('Tyres', false, pick('Type', 'tyreKind', [['sport', 'Sport'], ['touring', 'Touring'], ['wet', 'Wet weather']], 'ride'), ...S.tyres.map(slider)), group('Rider and load', false, ...S.rider.map(slider), pick('Drives on the', 'traffic', [['right', 'Right'], ['left', 'Left']], 'ride', () => 'derived')),
        group('Motorcycle', false, h('div', { class: 'row pick' }, h('span', {}, 'Paint'), swatches), h('div', { class: 'checks' }, check('ABS', 'abs'), check('Traction control', 'tc')), factRows(BIKE_FACTS), h('p', { class: 'note' }, 'BMW R 1200 GS, the liquid-cooled model from 2013. BMW does not publish its inertias, spring rates or suspension points, so those are estimates.')),
        group('This place', false, this.facts)),
      h('footer', { class: 'key' }, h('span', {}, how('measured'), 'measured'), h('span', {}, how('derived'), 'worked out'), h('span', {}, how('estimated'), 'estimated')));
    this.factRows = factRows; this.refresh();
  }
  private factRows: (l: { label: string; value: string; how: How }[]) => HTMLElement;
  refresh() { this.sync.forEach((f) => f()); this.mark(); this.drawPatches(); }
  private mark() { const now = sceneOf(this.c); for (const b of this.scenes.children) b.setAttribute('aria-pressed', String(b.textContent === now)); }
  place(p: Place, turn: string) { this.title.textContent = p.name; this.sub.textContent = turn; this.facts.replaceChildren(this.factRows(p.facts), ...p.credit.map((t) => h('p', { class: 'note' }, t))); }
  drawPatches() {
    const row = (p: Patch, i: number) => { const L = this.bend().length, one = (label: string, key: 's' | 'd' | 'length' | 'width', a: number, b: number, st: number, f: (v: number) => string) => { const o = h('output', {}, f(p[key])), r = h('input', { type: 'range', min: String(a), max: String(b), step: String(st), value: String(p[key]), 'aria-label': label }), fill = () => r.style.setProperty('--f', `${((Number(r.value) - a) / (b - a)) * 100}%`); fill(); r.addEventListener('input', () => { p[key] = Number(r.value); o.textContent = f(p[key]); fill(); this.on('both'); }); return h('label', { class: 'row' }, h('span', {}, label), o, r); };
      return h('div', { class: 'patch' }, h('div', { class: 'head' }, h('strong', {}, MATERIALS[p.material].label), h('button', { type: 'button', class: 'quiet', 'aria-label': `Remove ${MATERIALS[p.material].label}`, onclick: () => { this.c.patches.splice(i, 1); this.drawPatches(); this.on('both'); } }, icon('close'))), one('Along the bend', 's', -30, Math.round(L + 20), 1, (v) => (v < 0 ? `${-v} m before it` : `${v} m in`)), one('Across the road', 'd', -4, 4, 0.1, (v) => (Math.abs(v) < 0.05 ? 'on the centre line' : `${Math.abs(v).toFixed(1)} m ${v > 0 ? 'left' : 'right'}`)), one('Length', 'length', 0.5, 20, 0.5, (v) => `${v} m`), one('Width', 'width', 0.3, 6, 0.1, (v) => `${v.toFixed(1)} m`)); };
    this.patches.replaceChildren(...this.c.patches.map(row));
  }
}
