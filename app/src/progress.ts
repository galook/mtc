/** How far along a bend is while it is built. No page and no graphics in here, so it runs in tests. */

interface Plan { /** What it is called on the screen */ say: string; /** Seconds for each of `size`, until this device has been timed */ each: number; /** How many there are to do, until somebody knows better */ size: number; /** Whether their number means anything to people */ count?: boolean; /** What is left of the time once it was done on this device, where something of it is kept */ kept?: number; /** What has to be finished first */ after: Step[] }
export type Step = 'parts' | 'roads' | 'terrain' | 'fit' | 'photos' | 'width' | 'ground' | 'survey' | 'street' | 'trees' | 'plants' | 'land' | 'road' | 'ride' | 'shaders' | 'sharp';
/** All there is to do before a ride. The app's own files and the map load side by side, the rest goes one after another. */
export const STEPS: Record<Step, Plan> = {
  parts: { say: 'Loading the bike and the scenery', each: 0.08, size: 30, count: true, after: [] },
  roads: { say: 'Reading the roads', each: 0.5, size: 1, after: [] },
  terrain: { say: 'Loading terrain', each: 0.01, size: 40, count: true, after: [] },
  fit: { say: 'Fitting the road to the terrain', each: 0.07, size: 1, after: ['roads', 'terrain'] },
  photos: { say: 'Loading aerial photos', each: 0.003, size: 400, count: true, after: ['fit'] },
  width: { say: 'Measuring the road', each: 0.09, size: 1, after: ['photos'] },
  ground: { say: 'Shaping the ground', each: 0.3, size: 1, after: ['width', 'parts'] },
  survey: { say: 'Loading the heights of trees and houses', each: 0.5, size: 1, after: ['ground'] },
  street: { say: 'Building houses and fences', each: 0.28, size: 1, after: ['survey'] },
  /** Counted in hectares of growth, see src/world/vegetation.ts */ trees: { say: 'Finding every tree', each: 0.036, size: 30, after: ['street'] },
  plants: { say: 'Planting trees and grass', each: 0.33, size: 1, after: ['trees'] },
  land: { say: 'Building the terrain', each: 0.47, size: 1, after: ['plants'] },
  road: { say: 'Laying the road', each: 0.23, size: 1, after: ['land'] },
  ride: { say: 'Working out the ride', each: 0.5, size: 1, after: ['road'] },
  /** Counted in shaders. That many are built for the first bend, and the system keeps them */ shaders: { say: 'Preparing the picture', each: 0.03, size: 160, count: true, kept: 0.2, after: ['ride'] },
  sharp: { say: 'Choosing how sharp to draw', each: 0.18, size: 1, after: ['shaders'] },
};
const ALL = Object.keys(STEPS) as Step[], LAST: Step = 'sharp';
/** Says how much of a step is done, for example 14 of 212, starting with what is there already. Without numbers: all of it. A step begins by itself once the ones before it are finished. */
export type Tell = (step: Step, done?: number, of?: number) => void;
/** Seconds for each piece of a step, as timed on this device. */
export type Pace = Partial<Record<Step, number>>;

interface State { size: number; done: number; /** What was there when it was first heard of */ had: number; heard: boolean; began: number; over: boolean; took: number }
/** Share of a step after which its own speed counts as much as what was expected */
const TRUST = 0.15;
export class Progress {
  private s = {} as Record<Step, State>; private from: number; private top = 0; private now: Step = 'parts';
  constructor(private pace: Pace = {}, private clock = () => performance.now() / 1000) { this.from = clock(); for (const k of ALL) this.s[k] = { size: STEPS[k].size, done: 0, had: 0, heard: false, began: STEPS[k].after.length ? NaN : this.from, over: false, took: 0 }; this.now = this.slowest(); }
  tell: Tell = (k, done, of) => {
    const q = this.s[k]; if (q.over) return; if (of !== undefined && of > 0) q.size = of;
    if (done !== undefined) { q.done = Math.max(q.done, Math.min(done, q.size)); if (!q.heard) q.had = q.done; q.heard = true; return; }
    const t = this.clock(); q.over = true; q.done = q.size; q.took = t - q.began; for (const n of ALL) if (Number.isNaN(this.s[n].began) && STEPS[n].after.every((a) => this.s[a].over)) this.s[n].began = t;
  };
  private each(k: Step) { return this.pace[k] ?? STEPS[k].each; }
  /** Seconds a step still needs by itself. */
  private own(k: Step): number {
    const q = this.s[k], rest = q.size - q.done, plan = this.each(k) * rest; if (q.over || rest <= 0 || Number.isNaN(q.began)) return q.over ? 0 : plan;
    const t = this.clock() - q.began, got = q.done - q.had, few = TRUST * q.size; return got > 0 ? (rest * (this.each(k) * few + t)) / (few + got) : plan * Math.exp(-t / plan); // without news it gets nearer all the time and never arrives
  }
  /** Seconds until a step is finished, with all that comes before it. */
  private left(k: Step): number { return this.s[k].over ? 0 : this.own(k) + Math.max(0, ...STEPS[k].after.map((a) => this.left(a))); }
  /** How much of the whole wait has passed, from 0 to 1. It stops where a step takes longer than expected and never goes back. */
  share(): number { const t = this.clock() - this.from, l = this.left(LAST); return (this.top = Math.max(this.top, this.s[LAST].over ? 1 : t > 0 ? Math.min(0.995, t / (t + l)) : 0)); }
  /** The step under way that everything else waits for longest. */
  private slowest(): Step { let k = LAST; for (;;) { const open = STEPS[k].after.filter((a) => !this.s[a].over); if (!open.length) return k; k = open.reduce((a, b) => (this.left(b) > this.left(a) ? b : a)); } }
  /** What to say is being done, and how many pieces of it. It stays with a step until that is finished, so that two going on side by side do not flicker. */
  doing(): { say: string; count: string } { if (this.s[this.now].over) this.now = this.slowest(); const q = this.s[this.now], p = STEPS[this.now]; return { say: p.say, count: p.count && q.heard ? `${Math.floor(q.done)} of ${q.size}` : '' }; }
  /** The pace to expect next time: halfway between the one kept so far and what it was now. Steps that were partly done before anybody waited teach nothing, and neither does work that is usually kept but had to be done again, as after a new version. */
  learned(before: Pace = {}): Pace { const out: Pace = { ...before }; for (const k of ALL) { const q = this.s[k]; if (!q.over || q.had || !(q.took >= 0)) continue; const v = q.took / q.size, was = before[k], { kept } = STEPS[k]; if (kept && was !== undefined && v * kept > was) continue; out[k] = Number((was === undefined ? v * (kept ?? 1) : (was + v) / 2).toPrecision(3)); } return out; }
}
/** Reads a kept pace. Anything that makes no sense is left out. */
export function readPace(kept: string | null): Pace { const out: Pace = {}; try { const o = JSON.parse(kept ?? '{}'); for (const k of ALL) if (typeof o?.[k] === 'number' && o[k] >= 0 && o[k] < 60) out[k] = o[k]; } catch { /* starts afresh */ } return out; }

/** Adds up counts that grow side by side. Each call gives a counter of its own. */
export function tally(told: (done: number, of: number) => void) { const all: [number, number][] = []; return () => { const me: [number, number] = [0, 0]; all.push(me); return (done: number, of: number) => { me[0] = done; me[1] = of; let d = 0, n = 0; for (const [a, b] of all) { d += a; n += b; } told(d, n); }; }; }
