import type { Provenance } from './params';

export type Material = 'sma' | 'hra' | 'sett' | 'concrete' | 'gravel' | 'grass' | 'paint' | 'oil';
interface Curve { peak: number[]; slide: number[] } // at 32, 64 and 100 km/h
const V = [32, 64, 100];
/**
 * Straight-line braking grip. SMA and HRA come from motorcycle tyre tests in TRL PPR496
 * (Lambourn & Wesley); the rest are estimates and are labelled that way in the app.
 */
export const MATERIALS: Record<Material, { label: string; dry: Curve; wet: Curve; source: Provenance }> = {
  sma: { label: 'Stone mastic asphalt', dry: { peak: [1.2, 1.2, 1.2], slide: [0.85, 0.77, 0.72] }, wet: { peak: [1.07, 1.05, 1.01], slide: [0.72, 0.55, 0.38] }, source: 'measured' },
  hra: { label: 'Hot rolled asphalt', dry: { peak: [1.2, 1.2, 1.2], slide: [0.85, 0.78, 0.72] }, wet: { peak: [1.14, 1.2, 1.2], slide: [0.86, 0.75, 0.57] }, source: 'measured' },
  concrete: { label: 'Concrete', dry: { peak: [1.05, 1.05, 1.0], slide: [0.78, 0.72, 0.66] }, wet: { peak: [0.8, 0.74, 0.66], slide: [0.55, 0.45, 0.34] }, source: 'estimated' },
  sett: { label: 'Cobblestones', dry: { peak: [0.85, 0.82, 0.78], slide: [0.62, 0.56, 0.5] }, wet: { peak: [0.5, 0.45, 0.4], slide: [0.36, 0.28, 0.22] }, source: 'estimated' },
  gravel: { label: 'Loose gravel', dry: { peak: [0.5, 0.48, 0.45], slide: [0.42, 0.4, 0.38] }, wet: { peak: [0.48, 0.45, 0.42], slide: [0.4, 0.37, 0.34] }, source: 'estimated' },
  grass: { label: 'Verge', dry: { peak: [0.55, 0.5, 0.45], slide: [0.42, 0.38, 0.34] }, wet: { peak: [0.35, 0.3, 0.25], slide: [0.25, 0.2, 0.16] }, source: 'estimated' },
  paint: { label: 'Road paint', dry: { peak: [0.9, 0.88, 0.85], slide: [0.65, 0.6, 0.55] }, wet: { peak: [0.5, 0.45, 0.38], slide: [0.35, 0.28, 0.2] }, source: 'estimated' },
  oil: { label: 'Oil or diesel', dry: { peak: [0.35, 0.33, 0.3], slide: [0.22, 0.2, 0.18] }, wet: { peak: [0.2, 0.18, 0.15], slide: [0.12, 0.1, 0.08] }, source: 'estimated' },
};

export interface Patch { s: number; d: number; length: number; width: number; material: Material }

export interface Conditions {
  surface: Material; water: number /* mm */; roughness: number /* 0 smooth .. 3 broken */; bankScale: number;
  airT: number; roadT: number; windSpeed: number /* km/h */; windFrom: number /* deg */; gust: number /* 0..1 */; fog: number /* 0..1 */;
  hour: number; month: number;
  tyreT: number; pressure: number /* bar */; wear: number /* 0..1 */; tyreKind: 'sport' | 'touring' | 'wet';
  riderMass: number; luggage: number; hang: number /* m */; abs: boolean; tc: boolean;
  cornerSpeed: number /* km/h, 0 = rider decides */; maxLean: number /* deg */; traffic: 'right' | 'left';
  patches: Patch[];
}
export const defaults = (): Conditions => ({
  surface: 'sma', water: 0, roughness: 1, bankScale: 1, airT: 20, roadT: 28, windSpeed: 5, windFrom: 270, gust: 0.2, fog: 0,
  hour: 10.5, month: 7, tyreT: 45, pressure: 2.5, wear: 0.2, tyreKind: 'sport', riderMass: 80, luggage: 0, hang: 0.05, abs: true, tc: true,
  cornerSpeed: 0, maxLean: 36, traffic: 'right', patches: [],
});

const at = (c: number[], kmh: number) => { if (kmh <= V[0]) return c[0]; if (kmh >= V[2]) return Math.max(0.05, c[2] - (kmh - 100) * ((c[1] - c[2]) / 36) * 0.5); const i = kmh < V[1] ? 0 : 1, t = (kmh - V[i]) / (V[i + 1] - V[i]); return c[i] + (c[i + 1] - c[i]) * t; };

/** Grip multiplier from the tyre itself. Shape is an estimate: cold rubber is the big effect. */
export function tyreFactor(c: Conditions, wet: number): number {
  const opt = c.tyreKind === 'sport' ? 65 : c.tyreKind === 'touring' ? 50 : 38, width = c.tyreKind === 'sport' ? 48 : 58;
  const x = (c.tyreT - opt) / width, temp = x < 0 ? 1 - 0.32 * x * x : 1 - 0.2 * x * x;
  const kind = c.tyreKind === 'sport' ? 1.04 - 0.1 * wet : c.tyreKind === 'touring' ? 0.98 + 0.02 * wet : 0.92 + 0.16 * wet;
  const press = 1 - 0.09 * Math.min(1.5, Math.abs(c.pressure - 2.5)) ** 2 * 2;
  const worn = 1 - 0.05 * c.wear - 0.28 * wet * c.wear * c.wear;
  return Math.max(0.3, Math.max(0.55, temp) * kind * press * worn);
}

export function gripOf(m: Material, c: Conditions, v: number, tf: number, wet: number): [number, number] {
  const k = v * 3.6, M = MATERIALS[m], w = Math.min(1, wet);
  let p = at(M.dry.peak, k) * (1 - w) + at(M.wet.peak, k) * w, s = at(M.dry.slide, k) * (1 - w) + at(M.wet.slide, k) * w;
  // Standing water: above the classic aquaplaning speed for this pressure the tyre floats.
  if (c.water > 1.5) { const va = 6.35 * Math.sqrt(c.pressure * 100) * (1.15 - 0.35 * c.wear) * Math.max(0.75, 1.5 - c.water * 0.1); const f = Math.max(0, Math.min(1, (k - va * 0.8) / (va * 0.4))); p *= 1 - 0.8 * f; s *= 1 - 0.7 * f; }
  return [p * tf, Math.min(p * tf * 0.95, s * (0.5 + 0.5 * tf))];
}
