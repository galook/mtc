import type { Hint } from '../world/turns';
import { isAt, shape, words, type Bend } from './bend';
import { h } from './dom';
import { LISTED } from './pictures';
import { recent } from './recent';
import { sketch } from './sketch';

/** Metres across the drawn road while a bend is built. */
const ACROSS = 150;
/** The screen shown while a bend is built: its name, its numbers and its road, which fills up as the work gets done. */
export class Building {
  private about = h('div', { class: 'about' }); private road: SVGElement | null = null; private line: SVGGeometryElement | null = null; private dot: SVGElement | null = null; private long = 0; private goal = 0; private shown = 0; private last = 0; private turn = 0;
  /** `el` holds one box with the heading, `text` and the plain `bar`. The bar only shows while the road is not known yet. */
  constructor(private el: HTMLElement, private text: HTMLElement, private bar: HTMLElement) { text.before(this.about); }
  /** Opens the screen for a bend. The result takes what is being done and how far along it is, from 0 to 1. */
  start(lat: number, lon: number, hint?: Hint): (t: string, f: number) => void {
    const me = ++this.turn, known = [...LISTED, ...recent.list].find((b) => isAt(b, lat, lon, hint)) ?? null; this.goal = this.shown = 0; this.el.hidden = false; this.set(known);
    if (!known) sketch(lat, lon, hint).then((b) => { if (me === this.turn && !this.el.hidden) this.set(b); }).catch(() => { /* the bar will do, and the builder reports what is wrong */ });
    const say = (t: string, f: number) => { if (me !== this.turn) return; /* another bend was picked meanwhile */ this.text.textContent = t; this.goal = f; this.bar.style.transform = `scaleX(${f})`; }; say('Starting the graphics', 0.02);
    this.last = performance.now(); requestAnimationFrame(this.step); return say;
  }
  private set(b: Bend | null) {
    this.road?.remove(); this.road = this.line = this.dot = null; this.about.replaceChildren(); this.el.classList.toggle('plain', !b); if (!b) return;
    const w = words(b), svg = shape(b, ACROSS), rows = [['Turn', w.turn], ['Radius', w.radius], ['Slope', w.slope], ['Surface', w.surface]].filter((r) => r[1]);
    this.about.append(h('h1', {}, b.name), h('dl', {}, ...rows.map(([k, v]) => h('div', {}, h('dt', {}, k!), h('dd', {}, v!))))); this.road = svg; this.line = svg.querySelector('.done'); this.dot = svg.querySelector('.bike'); this.el.prepend(svg); this.long = this.line!.getTotalLength(); this.draw();
  }
  private step = (now: number) => {
    if (this.el.hidden) return; const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    // creep on a little between steps, so it never looks stuck
    this.goal = Math.min(0.985, this.goal + dt * 0.012); this.shown += (this.goal - this.shown) * (1 - Math.exp(-dt * 5)); this.draw(); requestAnimationFrame(this.step);
  };
  private draw() {
    if (!this.line || !this.dot) return; const p = this.line.getPointAtLength(this.shown * this.long);
    this.line.style.strokeDashoffset = String(1 - this.shown); this.dot.setAttribute('cx', String(p.x)); this.dot.setAttribute('cy', String(p.y));
  }
}
