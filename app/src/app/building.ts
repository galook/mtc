import { Progress, readPace, STEPS, type Pace, type Tell } from '../progress';
import type { Hint } from '../world/turns';
import { isAt, shape, words, type Bend } from './bend';
import { h, icon } from './dom';
import { LISTED } from './pictures';
import { recent } from './recent';
import { sketch } from './sketch';

/** Metres across the drawn road while a bend is built. */
const ACROSS = 150;
/** How long each step took here before: for the first bend after opening the page, when shaders are built and programs started, and for the others. */
const FIRST = 'turn-sim.pace.first', NEXT = 'turn-sim.pace.next';
const kept = (key: string): Pace => { try { return readPace(localStorage.getItem(key)); } catch { return {}; /* private window */ } };
/** The first picture of a page takes about four times as long as that of a later bend, because all its shaders are built then. */
const later = (): Pace => { const first = kept(FIRST); return { ...first, picture: (first.picture ?? STEPS.picture.each) / 4, ...kept(NEXT) }; };
/**
 * The screen shown while a bend is built: its name, its numbers and its road, which fills up as time passes. Half a road
 * means half of the wait, as well as `src/progress.ts` can tell.
 */
export class Building {
  private about = h('div', { class: 'about' }); private step = h('p', { 'aria-live': 'polite' }); private count = h('span'); private part = h('b', { role: 'progressbar', 'aria-label': 'Building the bend' }); /** Only shows while the road is not known yet */ private bar = h('i');
  readonly el = h('div', { class: 'loading', hidden: true }, h('div', {}, h('div', { class: 'brand' }, h('i', { class: 'post' }), 'Building the bend'), this.about, h('div', { class: 'doing' }, this.step, this.count, this.part), h('div', { class: 'bar' }, this.bar)));
  private road: SVGElement | null = null; private line: SVGGeometryElement | null = null; private dot: SVGElement | null = null; private long = 0; private filled = 0; private last = 0; private turn = 0; private progress = new Progress(); private store = FIRST;
  /** `leave` goes back to the map before the bend is there. */
  constructor(leave: () => void) { this.el.lastElementChild!.append(h('button', { type: 'button', class: 'stop', 'aria-keyshortcuts': 'Escape', onclick: leave }, icon('map'), 'Back to the map')); }
  /** Opens the screen for a bend. The result takes what has been done. A bend that was left goes on telling its own progress, which nobody sees any more. */
  start(lat: number, lon: number, hint?: Hint): Tell {
    const me = ++this.turn, known = [...LISTED, ...recent.list].find((b) => isAt(b, lat, lon, hint)) ?? null, p = (this.progress = new Progress(this.store === FIRST ? kept(FIRST) : later())); this.filled = 0; this.el.hidden = false; this.set(known);
    if (!known) sketch(lat, lon, hint).then((b) => { if (me === this.turn && !this.el.hidden) this.set(b); }).catch(() => { /* the bar will do, and the builder reports what is wrong */ });
    this.draw(); this.last = performance.now(); requestAnimationFrame(this.frame); return p.tell;
  }
  /** The bend is there: remembers how long everything took, for the next one. */
  learn() { try { localStorage.setItem(this.store, JSON.stringify(this.progress.learned(kept(this.store)))); } catch { /* then the next one is guessed again */ } this.store = NEXT; }
  private set(b: Bend | null) {
    this.road?.remove(); this.road = this.line = this.dot = null; this.about.replaceChildren(); this.el.classList.toggle('plain', !b); if (!b) return;
    const w = words(b), svg = shape(b, ACROSS), rows = [['Turn', w.turn], ['Radius', w.radius], ['Slope', w.slope], ['Surface', w.surface]].filter((r) => r[1]);
    this.about.append(h('h1', {}, b.name), h('dl', {}, ...rows.map(([k, v]) => h('div', {}, h('dt', {}, k!), h('dd', {}, v!))))); this.road = svg; this.line = svg.querySelector('.done'); this.dot = svg.querySelector('.bike'); this.el.prepend(svg); this.long = this.line!.getTotalLength(); this.draw();
  }
  private frame = (now: number) => {
    if (this.el.hidden) return; const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)); this.last = now;
    this.filled += (this.progress.share() - this.filled) * (1 - Math.exp(-dt * 12)); this.draw(); requestAnimationFrame(this.frame);
  };
  private draw() {
    const { say, count } = this.progress.doing(), per = String(Math.floor(this.filled * 100)); if (this.step.textContent !== say) this.step.textContent = say; /* or it would be read out again and again */ if (this.count.textContent !== count) this.count.textContent = count;
    if (this.part.textContent !== `${per}%`) { this.part.textContent = `${per}%`; this.part.setAttribute('aria-valuenow', per); }
    this.bar.style.transform = `scaleX(${this.filled})`; if (!this.line || !this.dot) return; const p = this.line.getPointAtLength(this.filled * this.long);
    this.line.style.strokeDashoffset = String(1 - this.filled); this.dot.setAttribute('cx', String(p.x)); this.dot.setAttribute('cy', String(p.y));
  }
}
