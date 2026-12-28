import { MATERIALS, defaults, type Conditions, type Material, type Patch } from '../physics/conditions';
import type { CamMode } from '../render/cameras';
import type { Extent, Mode } from '../sim';
import type { Hint } from '../world/turns';
import { PAINTS } from './panel';

/**
 * The whole setup of a ride in the part of the address after the #:
 *
 *   46.56275,8.36859,12,-170&rain=0.8&air=7&put=gravel,12,-0.5,5,2&view=rider
 *
 * First the bend (latitude, longitude and, for a turn picked on the map, its headings in and out
 * in degrees), then only what differs from a fresh start on that bend. Links from before there
 * were settings in them are just the first part, so they still open.
 */
export interface Bend { lat: number; lon: number; hint?: Hint }
export interface Ride extends Bend { c: Conditions; /** ridden the other way */ back: boolean; /** name of the paint */ paint: string; view: CamMode; who: Mode; /** the whole road or just the bend */ extent: Extent }
/** What a link says. The surface and the side of the road come from the map unless the link sets them. */
export interface Linked extends Omit<Ride, 'c'> { c: Partial<Conditions> }
/** What the map says about a road, which a fresh start uses instead of the usual defaults. */
export type FromMap = Pick<Conditions, 'surface' | 'traffic'>;

type NumberKey = { [K in keyof Conditions]: Conditions[K] extends number ? K : never }[keyof Conditions];
/** Name in the link, smallest and largest value, decimals. A new number in Conditions has to be added here to compile. */
const NUMBERS: Record<NumberKey, [name: string, min: number, max: number, decimals: number]> = {
  cornerSpeed: ['speed', 0, 130, 0], water: ['rain', 0, 5, 2], roughness: ['bumps', 0, 3, 2], bankScale: ['bank', -1, 2.5, 2],
  airT: ['air', -5, 40, 0], roadT: ['road', -10, 70, 0], windSpeed: ['wind', 0, 90, 0], windFrom: ['from', 0, 359, 0], gust: ['gust', 0, 1, 2], fog: ['fog', 0, 1, 2],
  hour: ['hour', 5, 22, 2], month: ['month', 1, 12, 0], tyreT: ['tyre', 0, 100, 0], pressure: ['bar', 1.2, 3.4, 2], wear: ['wear', 0, 1, 2],
  riderMass: ['rider', 45, 140, 0], luggage: ['load', 0, 60, 0], hang: ['hang', 0, 0.25, 2], maxLean: ['lean', 15, 48, 0],
};
const VIEWS: Record<CamMode, true> = { chase: true, rider: true, roadside: true, drone: true, orbit: true, replay: true };
const RIDERS: Record<Mode, true> = { auto: true, assist: true, raw: true };
const EXTENTS: Record<Extent, true> = { road: true, bend: true };
const TYRES: Record<Conditions['tyreKind'], true> = { sport: true, touring: true, wet: true };
const SIDES: Record<Conditions['traffic'], true> = { left: true, right: true };
const PATCHES = 6, DEG = 180 / Math.PI;

const text = (v: number, decimals: number) => String(Number(v.toFixed(decimals)) + 0);
/** A plain decimal number kept inside its limits, or undefined for anything else. */
const number = (s: string | undefined, min: number, max: number, decimals: number) => (/^-?\d{1,6}(\.\d{1,12})?$/.test(s ?? '') ? Number(Math.max(min, Math.min(max, Number(s))).toFixed(decimals)) + 0 : undefined);
const oneOf = <T extends string>(s: string | null, all: Record<T, unknown>) => (s !== null && Object.hasOwn(all, s) ? (s as T) : undefined);

/** The part of a link that says which bend it is. A link of its own, with the usual settings. */
export function writeBend(r: Pick<Bend, 'lat' | 'lon' | 'hint'>): string { const out = [r.lat.toFixed(5), r.lon.toFixed(5)]; if (r.hint) out.push(text(r.hint.from * DEG, 0), text(r.hint.to * DEG, 0)); return out.join(','); }
export function writeLink(r: Ride, map: FromMap): string {
  const base: Conditions = { ...defaults(), ...map }, c = r.c;
  const bits = [writeBend(r)], add = (name: string, value: string, usual: string) => { if (value !== usual) bits.push(`${name}=${value}`); };
  for (const [k, [name, , , decimals]] of Object.entries(NUMBERS) as [NumberKey, (typeof NUMBERS)[NumberKey]][]) add(name, text(c[k], decimals), text(base[k], decimals));
  add('on', c.surface, base.surface); add('side', c.traffic, base.traffic); add('rubber', c.tyreKind, base.tyreKind); add('abs', c.abs ? '1' : '0', base.abs ? '1' : '0'); add('tc', c.tc ? '1' : '0', base.tc ? '1' : '0');
  // a patch that was only just added has no place on the road yet
  for (const p of c.patches.slice(0, PATCHES)) if (Number.isFinite(p.s)) bits.push(`put=${[p.material, text(p.s, 1), text(p.d, 1), text(p.length, 1), text(p.width, 1)].join(',')}`);
  add('back', r.back ? '1' : '0', '0'); add('paint', r.paint.toLowerCase(), PAINTS[0][0].toLowerCase()); add('view', r.view, 'chase'); add('who', r.who, 'auto'); add('ride', r.extent, 'road');
  return bits.join('&');
}

/** Reads the part of an address after the #. Null when it names no bend; anything else that makes no sense is left out. */
export function readLink(hash: string): Linked | null {
  let s = hash.replace(/^#/, ''); try { s = decodeURIComponent(s); } catch { /* not escaped */ }
  // text around a pasted link likes to leave a full stop or a bracket behind
  const [at, ...rest] = s.slice(0, 2000).replace(/[^\w]+$/, '').split('&'), n = at.split(','), lat = number(n[0], -90, 90, 5), lon = number(n[1], -180, 180, 5); if (lat === undefined || lon === undefined || Math.abs(lat) > 85) return null;
  const from = number(n[2], -360, 360, 3), to = number(n[3], -360, 360, 3), q = new URLSearchParams(rest.join('&')), c: Partial<Conditions> = {};
  for (const [k, [name, min, max, decimals]] of Object.entries(NUMBERS) as [NumberKey, (typeof NUMBERS)[NumberKey]][]) { const v = number(q.get(name) ?? undefined, min, max, decimals); if (v !== undefined) c[k] = v; }
  if (c.cornerSpeed) c.cornerSpeed = Math.max(15, c.cornerSpeed); // 0 leaves it to the rider, and below 15 a motorcycle falls over
  const surface = oneOf<Material>(q.get('on'), MATERIALS), traffic = oneOf(q.get('side'), SIDES), tyreKind = oneOf(q.get('rubber'), TYRES); if (surface) c.surface = surface; if (traffic) c.traffic = traffic; if (tyreKind) c.tyreKind = tyreKind;
  for (const k of ['abs', 'tc'] as const) if (/^[01]$/.test(q.get(k) ?? '')) c[k] = q.get(k) === '1';
  const patches = q.getAll('put').map(patch).filter((p) => p !== null).slice(0, PATCHES); if (patches.length) c.patches = patches;
  const paint = PAINTS.find(([name]) => name.toLowerCase() === q.get('paint'))?.[0] ?? PAINTS[0][0];
  return { lat, lon, hint: from !== undefined && to !== undefined ? { from: from / DEG, to: to / DEG } : undefined, c, back: q.get('back') === '1', paint, view: oneOf(q.get('view'), VIEWS) ?? 'chase', who: oneOf(q.get('who'), RIDERS) ?? 'auto', extent: oneOf(q.get('ride'), EXTENTS) ?? 'road' };
}
function patch(t: string): Patch | null {
  const v = t.split(','), material = oneOf<Material>(v[0], MATERIALS), s = number(v[1], -3000, 3000, 1), d = number(v[2], -4, 4, 1), length = number(v[3], 0.5, 20, 1), width = number(v[4], 0.3, 6, 1);
  return material && s !== undefined && d !== undefined && length !== undefined && width !== undefined ? { s, d, length, width, material } : null;
}
/** The conditions a link asks for on this road. Takes just these two from `map`, which may be a whole place: conditions go to the worker, and most of a place cannot. */
export const linkedConditions = (l: Linked, { surface, traffic }: FromMap): Conditions => ({ ...defaults(), surface, traffic, ...l.c });

/** Keeps the address in step with the settings, so a reload or a copied address brings them back. `link` answers null while there is no ride. */
export function keepAddress(link: () => string | null): () => void {
  let timer = 0; const write = () => { const l = link(); if (l !== null && location.hash !== `#${l}`) history.replaceState(history.state, '', `#${l}`); }, soon = () => { clearTimeout(timer); timer = window.setTimeout(write, 300); };
  // every setting is changed by one of these, wherever its control lives
  for (const e of ['input', 'change', 'click', 'keyup']) addEventListener(e, soon); return write;
}
