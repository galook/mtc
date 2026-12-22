import { isAt, sentence, shape, words, type Bend } from './bend';
import { h, icon } from './dom';
import { LISTED, picture } from './pictures';
import './start.css';
import { PASSES } from './places';
import { listed, recent } from './recent';

/** Metres across a drawn shape: close up next to a picture, wider when it stands in for one. */
const SMALL = 96, LARGE = 150;
type Spot = Pick<Bend, 'lat' | 'lon' | 'hint'>;
interface Card { b: Bend; el: HTMLButtonElement; label: string }

/** The bends to choose from, each with its picture, shape and numbers. One click shows a bend on the map, the next one rides it. */
export class Cards {
  el = h('div', { class: 'places' }); private ridden = h('section', { class: 'pass ridden' }); private listed: Card[] = []; private old: Card[] = []; private chosen: Spot | null = null;
  constructor(private on: { pick: (b: Bend, name: string) => void; ride: (b: Bend) => void }) {
    this.el.append(this.ridden);
    for (const p of PASSES) {
      const row = h('div', { class: 'bends' });
      p.bends.forEach(([lat, lon], i) => {
        const b = LISTED.find((l) => l.lat === lat && l.lon === lon); if (!b) return; const w = words(b), c = this.card(b, `${p.name}, bend ${i + 1}`, picture(b.id), w.turn, [`${w.radius} radius`, w.slope, w.surface]);
        this.listed.push(c); row.append(c.el);
      });
      this.el.append(h('section', { class: 'pass' }, h('h2', {}, p.name, h('small', {}, p.where)), row));
    }
    this.el.append(h('p', { class: 'note' }, 'Pictures are from this app. Roads © OpenStreetMap contributors (ODbL), terrain Mapterhorn, aerial photos swisstopo, basemap.at, IGN France, ČÚZK and Sentinel-2 cloudless by EOX.'));
    this.el.addEventListener('keydown', (e) => this.arrows(e)); this.refresh();
  }
  private card(b: Bend, label: string, src: string | undefined, title: string, facts: (string | undefined)[]): Card {
    const shot = h('span', { class: 'shot' }), go = h('span', { class: 'go' }, icon('play'), 'Ride'), drawn = () => { shot.classList.add('drawn'); shot.replaceChildren(shape(b, LARGE), go); };
    if (src) shot.append(h('img', { alt: '', loading: 'lazy', decoding: 'async', draggable: false, src, onerror: drawn }), shape(b, SMALL), go); else drawn();
    const el = h('button', { type: 'button', class: 'card', onclick: () => (this.isChosen(b) ? this.on.ride(b) : this.on.pick(b, label)) }, shot, h('strong', {}, title), h('small', {}, facts.filter(Boolean).join(', ')));
    const c = { b, el, label }; this.name(c); return c;
  }
  private isChosen(b: Bend) { const c = this.chosen; return !!c && isAt(b, c.lat, c.lon, c.hint); }
  private name(c: Card) { const on = this.isChosen(c.b); c.el.setAttribute('aria-label', `${on ? 'Ride ' : ''}${c.label}: ${sentence(c.b)}`); c.el.setAttribute('aria-current', String(on)); }
  /** Show the bends ridden lately, as they are now. */
  refresh() {
    this.old = recent.list.map((b) => { const k = listed(b), w = words(b); return this.card(b, b.name, (k && picture(k.id)) ?? b.shot, b.name, [w.turn, `${w.radius} radius`]); }); this.ridden.hidden = !this.old.length;
    const clear = h('button', { type: 'button', class: 'quiet', 'aria-label': 'Clear the bends ridden lately', onclick: () => { recent.clear(); this.refresh(); this.listed[0]?.el.focus(); } }, 'Clear');
    this.ridden.replaceChildren(h('h2', {}, 'Ridden lately', clear), h('div', { class: 'bends' }, ...this.old.map((c) => c.el)));
  }
  /** Marks the card of a bend chosen anywhere on this screen and returns the bend, or nothing when it has no card. */
  mark(at: Spot): Bend | null {
    this.chosen = at; const all = [...this.listed, ...this.old], hit = all.filter((c) => this.isChosen(c.b)); for (const c of all) this.name(c);
    if (hit.length && !hit.some((c) => c.el === document.activeElement)) hit[0].el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return hit[0]?.b ?? null;
  }
  /** Arrow keys move between cards by where they are on the screen. */
  private arrows(e: KeyboardEvent) {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key], from = (e.target as HTMLElement).closest('.card'); if (!d || !from || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); const at = (x: Element) => { const r = x.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [x, y] = at(from); let best: HTMLElement | null = null, bs = Infinity;
    for (const { el } of [...this.old, ...this.listed]) { if (el === from) continue; const [u, v] = at(el), along = (u - x) * d[0] + (v - y) * d[1], off = Math.abs((u - x) * d[1]) + Math.abs((v - y) * d[0]); if (along < 20 || (d[0] && off > 40)) continue; if (along + off * 2 < bs) { bs = along + off * 2; best = el; } }
    best?.focus();
  }
}
