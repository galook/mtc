import type { Simulation } from '../sim';
import { h, icon } from './dom';
import type { ResultCard } from './result';
import type { Telemetry } from './telemetry';

/** Wide enough for both drawers and a usable picture between them. Below this, opening one closes the other. */
const BOTH = '(min-width: 1200px)';
/** How long the pointer rests before the controls step back, in milliseconds. */
const REST = 2500;
/** A pause between two frames that means the ride has just opened or the tab was away, not that the machine is slow. */
const AWAY = 2000;
const STORE = 'turn-sim.drawers';
type Side = 'left' | 'right';
const DRAWERS: Record<Side, { name: string; key: string }> = { left: { name: 'Settings', key: 'o' }, right: { name: 'Ride data', key: 'i' } };

/** Folds a row of choices into one button that shows the current choice. The row itself keeps working as before. */
export function menu(label: string, seg: HTMLElement, name: string, keys = ''): HTMLElement {
  const now = h('b'), pop = h('div', { class: 'pop', hidden: true }, seg), all = () => [...seg.children] as HTMLElement[], chosen = () => all().find((b) => b.getAttribute('aria-checked') === 'true');
  const button = h('button', { type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', onclick: () => show(!!pop.hidden) }, h('span', {}, label), now, icon('more')), el = h('div', { class: `menu ${name}` }, button, pop);
  const names = new Map(all().map((b, i) => { const t = b.textContent!; if (keys[i]) b.append(h('kbd', {}, keys[i])); return [b, t]; }));
  const sync = () => { const c = chosen(); now.textContent = (c && names.get(c)) ?? ''; button.setAttribute('aria-label', `${label}: ${now.textContent}`); };
  const show = (on: boolean) => { if (pop.hidden === !on) return; const inside = pop.contains(document.activeElement); pop.hidden = !on; button.setAttribute('aria-expanded', String(on)); if (on) (chosen() ?? all()[0])?.focus(); else if (inside) button.focus(); };
  seg.addEventListener('click', () => show(false));
  el.addEventListener('focusout', (e) => { const to = e.relatedTarget as Node | null; if (to && !el.contains(to)) show(false); });
  addEventListener('pointerdown', (e) => { if (!el.contains(e.target as Node)) show(false); }, true);
  // while the list is open these keys move through it instead of steering the bike
  pop.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!step && !/^(Escape|Enter|Tab| )$/.test(e.key)) return;
    e.stopPropagation(); if (e.key === 'Escape') show(false); if (step) { e.preventDefault(); const l = all(), i = l.indexOf(document.activeElement as HTMLElement); l[(i + step + l.length) % l.length].focus(); }
  });
  new MutationObserver(sync).observe(seg, { subtree: true, attributes: true, attributeFilter: ['aria-checked'] }); sync(); return el;
}

/** How long the computer's ride takes when nothing goes wrong. The timeline shows this much, or a short one would give a fall away. */
export function fullTime(sim: Simulation): number {
  const { v } = sim.line, { ds, n } = sim.road, stop = Math.min(sim.finishIndex, n - 5); let t = sim.tail;
  for (let i = sim.startIndex; i < stop; i++) t += ds / Math.max(2, v[i]); return t;
}

/** How far a ride by hand has come, from 0 to 1. Nobody knows how long it will take, only how much road is left. */
export function along(sim: Pick<Simulation, 'samples' | 'road' | 'startIndex' | 'finishIndex'>): number { const { ds } = sim.road, a = sim.startIndex * ds, s = sim.samples.at(-1)?.s ?? a; return Math.max(0, Math.min(1, (s - a) / Math.max(1, sim.finishIndex * ds - a))); }

interface Parts { ride: HTMLElement; canvas: HTMLElement; hud: HTMLElement; hint: HTMLElement; dock: HTMLElement; credit: HTMLElement; time: HTMLInputElement; settings: HTMLElement; data: Telemetry; card: ResultCard; toMap: () => void; /** Hide everything, or bring it back */ hide: () => void }
/** What the ride looks like at this moment. */
export interface Now { playing: boolean; live: boolean; /** ridden by the user, now or in the ride being replayed */ mine: boolean; t: number; sim: Simulation }

/**
 * Everything around the 3D view: two drawers, the controls that step back while a ride plays, and
 * the moment the outcome may be known. `update` runs once per frame and works from what it is given,
 * so nothing has to report a new ride, a seek or a pause.
 */
export class RideScreen {
  /** How much of the ride may be drawn: the time watched so far, or everything once it has been seen */ shown = 0;
  /** Holds what is drawn over the picture, inset by the open drawers. It lets the pointer through: what goes in here and wants clicks needs `pointer-events: auto`. */ over: HTMLElement; private bar: Record<Side, HTMLElement>; private want: Record<Side, boolean> = { left: false, right: false }; private wide = matchMedia(BOTH);
  private samples: unknown = null; private full = 0; private ended = false; private closed = false; private woke = 0; private ran = 0; private at = [0, 0]; private shift: [number, number] = [0, 0]; private goal: [number, number] = [0, 0]; private key = ''; private stage: HTMLElement;

  constructor(private p: Parts) {
    const opener = (s: Side) => { const d = DRAWERS[s]; return h('button', { type: 'button', class: 'glass', 'aria-keyshortcuts': d.key, 'aria-expanded': 'false', onclick: () => this.open(s, true, true) }, d.name, h('kbd', {}, d.key.toUpperCase())); };
    this.bar = { left: h('div', { class: 'bar-l' }, opener('left'), h('button', { type: 'button', class: 'glass', onclick: p.toMap }, icon('map'), 'Map')), right: h('div', { class: 'bar-r' }, opener('right')) };
    const back = h('button', { type: 'button', class: 'glass unhide', 'aria-keyshortcuts': 'h', onclick: p.hide }, 'Show the controls', h('kbd', {}, 'H'));
    this.over = h('div', { class: 'over' }, h('div', { class: 'top' }, p.hud, this.bar.left, back, this.bar.right), h('div', { class: 'foot' }, p.card.el, p.hint, p.dock), p.credit, p.card.voice);
    this.stage = h('main', { class: 'stage' }, p.canvas, this.over); p.ride.append(this.stage, p.settings, p.data.el);
    for (const s of ['left', 'right'] as const) { const el = this.drawer(s), d = DRAWERS[s]; el.querySelector('.head')!.append(h('button', { type: 'button', class: 'quiet round shut', 'aria-label': `Close ${d.name.toLowerCase()}`, title: `Close (${d.key.toUpperCase()})`, 'aria-keyshortcuts': d.key, onclick: () => this.open(s, false, true) }, icon('close'))); }
    try { Object.assign(this.want, JSON.parse(localStorage.getItem(STORE) ?? '{}')); } catch { /* private window: start with both closed */ }
    this.wide.addEventListener('change', () => this.arrange()); this.arrange(); this.listen();
  }
  get el() { return this.stage; }
  private drawer(s: Side) { return s === 'left' ? this.p.settings : this.p.data.el; }

  /** Opens or closes a drawer and remembers it. `move` takes the keyboard focus along. */
  open(s: Side, on: boolean, move = false) {
    const el = this.drawer(s), inside = el.contains(document.activeElement); if (on && this.p.ride.classList.contains('bare')) this.p.hide();
    this.want[s] = on; if (on && !this.wide.matches) this.want[s === 'left' ? 'right' : 'left'] = false; try { localStorage.setItem(STORE, JSON.stringify(this.want)); } catch { /* not kept, then */ }
    this.arrange(); if (on && move) el.querySelector<HTMLElement>('.shut')!.focus({ preventScroll: true }); else if (!on && (move || inside)) this.bar[s].querySelector('button')!.focus();
  }
  private arrange() {
    const both = this.want.left && this.want.right && !this.wide.matches;
    for (const s of ['left', 'right'] as const) { const on = this.want[s] && !(both && s === 'right'), el = this.drawer(s); el.classList.toggle('open', on); el.inert = !on; this.p.ride.classList.toggle(`open-${s}`, on); this.bar[s].querySelector('button')!.setAttribute('aria-expanded', String(on)); }
  }

  private listen() {
    const { ride, canvas, card } = this.p, wake = () => (this.woke = performance.now());
    // the browser also reports a move when only the page moved under a resting pointer
    ride.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - this.at[0], e.clientY - this.at[1]) > 2) { this.at = [e.clientX, e.clientY]; wake(); } }); ride.addEventListener('pointerdown', wake); ride.addEventListener('wheel', wake, { passive: true });
    this.p.time.addEventListener('input', () => this.p.data.whole());
    // a control reached with the Tab key keeps its own keys; everything else goes to the ride
    ride.addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if (t !== canvas && /^(Tab|Enter| |Arrow\w+)$/.test(e.key) && t.matches(':focus-visible') && !(e.key === ' ' && t.matches('input[type=range]'))) e.stopPropagation(); });
    addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement; if (ride.hidden || e.metaKey || e.ctrlKey || e.altKey || e.repeat || t.matches('select, textarea, input:not([type=range], [type=checkbox])')) return; const k = e.key.toLowerCase();
      for (const s of ['left', 'right'] as const) if (k === DRAWERS[s].key) this.open(s, !this.drawer(s).classList.contains('open') || ride.classList.contains('bare'));
      if (k === 'escape') { const s = (['left', 'right'] as const).find((q) => this.drawer(q).contains(t)); if (s) this.open(s, false, true); else if (!card.el.hidden) this.dismiss(); }
    });
    card.onclose = () => this.dismiss(); new ResizeObserver(() => (this.key = '')).observe(card.el); // the text in it can change its height
  }
  private dismiss() { this.closed = true; if (this.p.card.el.contains(document.activeElement)) this.p.canvas.focus(); }

  /** Called once per frame, after the ride has been drawn. */
  update({ playing, live, mine, t, sim }: Now) {
    const { ride, time, data, card } = this.p, now = performance.now(), end = sim.samples.at(-1)?.t ?? 0; if (now - this.ran > AWAY) this.woke = now; this.ran = now;
    if (sim.samples !== this.samples) { this.samples = sim.samples; this.ended = false; this.shown = 0; this.full = live ? 0 : fullTime(sim); }
    const held = time.matches(':active'), done = !live && end > 0 && t >= end - 0.02; if (done && !held) this.ended = true; if (!done) this.closed = false;
    this.shown = this.ended || data.isWhole ? Infinity : Math.max(this.shown, t); data.reveal(t, this.ended);
    const span = this.ended ? end : Math.max(end, this.full); time.max = String(span); time.style.setProperty('--f', `${(mine && live ? along(sim) : t / Math.max(0.1, span)) * 100}%`);
    const show = done && !held && !this.closed; if (show === card.el.hidden) { if (show && data.current) card.show(data.current, mine); else card.hide(); }

    const bare = ride.classList.contains('bare'), on = document.activeElement, busy = this.over.contains(on) && !card.el.contains(on) && on!.matches(':focus-visible');
    const stay = busy || (!playing && !bare) || !!this.over.querySelector('.pop:not([hidden])') || !!this.over.querySelector('.dock:hover, .top button:hover'); this.stage.classList.toggle('away', !stay && now - this.woke > REST);
  }

  /** How far the middle of the free part of the picture lies from the middle of the window, in pixels to the right and down. Moves along as a drawer slides or the result comes up. */
  middle(calm: boolean): [number, number] {
    const { ride, card } = this.p, key = `${ride.className} ${ride.dataset.touch} ${innerWidth} ${innerHeight} ${card.el.hidden}`;
    if (key !== this.key) { this.key = key; const css = getComputedStyle(ride), px = (v: string) => parseFloat(css.getPropertyValue(v)) || 0; this.goal = [(px('--l') - px('--r')) / 2, -(px('--b') + (card.el.hidden ? 0 : card.el.offsetHeight)) / 2]; }
    for (const i of [0, 1] as const) { const to = this.goal[i], d = to - this.shift[i]; this.shift[i] = calm || Math.abs(d) < 0.5 ? to : this.shift[i] + d * 0.2; } return this.shift;
  }
}
