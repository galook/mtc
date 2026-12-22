import type { Outcome, Sample } from '../sim';
import { h, s } from './dom';
import { stretch, type RoadRun } from './results';

/** One finished or running ride, with distances measured from where the bend starts. */
export interface Run { x: Float32Array; t: Float32Array; v: Float32Array; lean: Float32Array; useF: Float32Array; useR: Float32Array; n: number; bend: number; outcome: Outcome; cause: string; apexV: number; maxLean: number; maxUse: number; time: number; done: boolean; note: string; /** Only when the whole road was ridden */ road?: RoadRun }
/** Grip used over the last tenth of a second or so, weighted by wheel load: a wheel skipping over a bump for a few milliseconds is not a slide. */
function grip(q: Sample[], use: 'useF' | 'useR', load: 'fzF' | 'fzR'): Float32Array {
  const r = new Float32Array(q.length); let a = 0, b = 0, u = 0, w = 0; for (let i = 0; i < q.length; i++) { while (b < q.length && q[b].t <= q[i].t + 0.08) { u += q[b][use] * q[b][load]; w += q[b][load]; b++; } while (q[a].t < q[i].t - 0.08) { u -= q[a][use] * q[a][load]; w -= q[a][load]; a++; } r[i] = w > 1 ? Math.max(0, (u / w) * 100) : 0; } return r;
}
export function toRun(sm: Sample[], start: number, end: number, ds: number, outcome: Outcome, cause: string, done: boolean, note: string): Run {
  const a = start * ds, up = sm.filter((q) => !q.pose[15]), n = up.length, f = (g: (q: Sample) => number) => Float32Array.from(up, g), r: Run = { x: f((q) => q.s - a), t: f((q) => q.t), v: f((q) => q.v * 3.6), lean: f((q) => Math.abs(q.lean) * 57.2958), useF: grip(up, 'useF', 'fzF'), useR: grip(up, 'useR', 'fzR'), n, bend: (end - start) * ds, outcome, cause, apexV: Infinity, maxLean: 0, maxUse: 0, time: 0, done, note };
  return sums(r, n);
}
/** The same ride with its figures taken over the first `n` moments only. */
function sums(run: Run, n: number): Run {
  const r = { ...run, n, apexV: Infinity, maxLean: 0, maxUse: 0, time: 0 }; let t0 = -1, t1 = 0; for (let i = 0; i < n; i++) { if (r.x[i] >= 0 && r.x[i] <= r.bend) { r.apexV = Math.min(r.apexV, r.v[i]); if (t0 < 0) t0 = r.t[i]; t1 = r.t[i]; } if (r.x[i] > -60 && r.x[i] < r.bend + 40) { r.maxLean = Math.max(r.maxLean, r.lean[i]); r.maxUse = Math.max(r.maxUse, Math.min(150, r.useF[i]), Math.min(150, r.useR[i])); } } r.time = t0 < 0 ? 0 : t1 - t0; return r;
}
const good = (r: Run) => r.outcome === 'made it';
/** How a finished ride went, in words. */
export function verdict(r: Run): { title: string; cause: string; bad: boolean } {
  const most = r.road?.maxUse ?? r.maxUse, spare = most > 92 ? 'Close to the limit: almost no grip left in reserve.' : `${Math.max(0, 100 - Math.round(most))}% of the grip was still in reserve at the tightest moment.`;
  return { title: good(r) ? (r.road ? 'Made it to the end' : 'Made it round') : r.outcome[0].toUpperCase() + r.outcome.slice(1), cause: good(r) ? r.cause || spare : `${r.cause} ${r.road?.where ?? ''}`.trim(), bad: !good(r) };
}
/** The numbers worth comparing between rides. `over` is false while the ride is still being watched. */
export function figures(r: Run, over = true): [string, string][] {
  const early = (x: number) => reached(r, x) && (over ? 'not reached' : '–');
  return [
    ['Slowest in the bend', early(0) ?? (Number.isFinite(r.apexV) ? `${r.apexV.toFixed(0)} km/h` : over ? 'not reached' : '–')], ['Most lean', early(-60) ?? `${r.maxLean.toFixed(0)}°`],
    ['Most grip used', early(-60) ?? (r.maxUse > 104 ? 'all of it' : `${r.maxUse.toFixed(0)}%`)], ['Time in the bend', early(0) ?? (over && !good(r) ? 'did not finish' : over || r.time ? `${r.time.toFixed(1)} s` : '–')],
  ];
}
/** Says so when a ride over the whole road has not come as far as `x` metres from the start of the chosen bend. */
export const reached = (q: Run, x: number) => (q.road && q.n && q.x[q.n - 1] < x ? 'not reached' : null);
/** What a ride over the whole road adds. All of it gives the outcome away. */
export const roadFigures = ({ road, ...r }: Run): [string, string][] => [
  ['Bends ridden', road ? `${road.passed} of ${road.bends}` : 'one'], ['Tightest bend', road?.tightest ?? 'the chosen one'], ['Most grip on the road', road?.hardest ?? 'not ridden'], ['Time for the road', !road ? 'not ridden' : r.outcome === 'made it' ? `${road.time.toFixed(1)} s` : 'did not finish'],
];
const W = 292, L = 30, R = 8, FRONT = '#3987e5', REAR = '#e07f1f', OLD = '#8b8b91';
interface Series { key: 'v' | 'lean' | 'useF' | 'useR'; name: string; color: string }
class Chart {
  el: HTMLElement; private svg: SVGElement; private body = s('g'); private cross = s('line', { y1: 6, class: 'cross' }); private head = s('line', { y1: 6, class: 'playhead' }); private dots = s('g'); private curtain = s('rect', { x: 0, y: 0, width: W, height: 200 }); private id: string; H: number;
  constructor(title: string, private unit: string, private series: Series[], private ticks: number[], private limit: number | null, H = 96) { this.H = H; this.id = `seen-${title.replace(/\W+/g, '-')}`; this.cross.setAttribute('y2', String(H - 18)); this.head.setAttribute('y2', String(H - 18)); this.svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': title }, s('clipPath', { id: this.id }, this.curtain), this.body, this.cross, this.dots, this.head); this.el = h('figure', {}, h('figcaption', {}, h('span', {}, title), series.length > 1 && h('span', { class: 'legend' }, ...series.map((q) => { const k = h('span', {}, q.name); const i = h('i'); i.style.background = q.color; k.prepend(i); return k; }))), this.svg as unknown as Node); }
  top = 100; x = (m: number, a: number, b: number) => L + ((m - a) / (b - a)) * (W - L - R); private y = (v: number) => 6 + (1 - Math.min(1.02, v / this.top)) * (this.H - 24);
  /** Draws the whole of `run`, scaled to the part already `seen`, so that the scale gives nothing away. `over` marks where a ride ended early. */
  draw(run: Run, old: Run | null, a: number, b: number, seen: Run, over: boolean) {
    let mx = 0; for (const r of [seen, old]) if (r) for (const q of this.series) for (let i = 0; i < r.n; i++) if (r.x[i] >= a) mx = Math.max(mx, r[q.key][i]); this.top = this.limit ? 125 : this.ticks.find((t) => t >= mx * 1.04) ?? this.ticks[this.ticks.length - 1]; const kids: Node[] = [], H = this.H; const x0 = this.x(0, a, b), x1 = this.x(Math.min(b, run.bend), a, b); kids.push(s('rect', { x: x0, y: 6, width: Math.max(0, x1 - x0), height: H - 24, class: 'bend' }));
    for (const o of run.road?.others ?? []) if (o.x1 > a && o.x0 < b) { const p = this.x(Math.max(a, o.x0), a, b), q = this.x(Math.min(b, o.x1), a, b); kids.push(s('rect', { x: p, y: 6, width: q - p, height: H - 24, class: 'bend other' })); }
    for (const t of this.limit ? [0, 50, 100] : [0, this.top / 2, this.top]) kids.push(s('line', { x1: L, x2: W - R, y1: this.y(t), y2: this.y(t), class: this.limit === t ? 'limit' : 'grid' }), s('text', { x: L - 5, y: this.y(t) + 3.5, class: 'tick', 'text-anchor': 'end' }, String(t)));
    const step = b - a > 260 ? 100 : 50; for (let m = Math.ceil(a / step) * step; m <= b; m += step) kids.push(s('text', { x: this.x(m, a, b), y: H - 5, class: 'tick', 'text-anchor': this.x(m, a, b) > W - R - 14 ? 'end' : 'middle' }, m === 0 ? 'bend' : `${m} m`));
    const path = (r: Run, k: Series['key']) => { let d = '', pen = false; for (let i = 0; i < r.n; i += 2) { if (r.x[i] < a || r.x[i] > b) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${this.x(r.x[i], a, b).toFixed(1)} ${this.y(r[k][i]).toFixed(1)}`; pen = true; } return d; };
    if (old) for (const q of this.series) kids.push(s('path', { d: path(old, q.key), stroke: OLD, class: 'old', ...(q.key === 'useR' ? { 'stroke-dasharray': '3 3' } : {}) })); for (const q of this.series) kids.push(s('path', { d: path(run, q.key), stroke: q.color, class: 'line', 'clip-path': `url(#${this.id})` }));
    if (over && !/made it|riding/.test(run.outcome) && run.n) { const i = run.n - 1, q = this.series[0]; kids.push(s('circle', { cx: this.x(Math.min(b, run.x[i]), a, b), cy: this.y(run[q.key][i]), r: 4, class: 'end' })); }
    this.body.replaceChildren(...kids);
  }
  /** Shows the lines up to `m` metres, or all of them. */
  upTo(m: number | null, a: number, b: number) { this.curtain.setAttribute('width', String(m == null ? W : Math.max(0, this.x(m, a, b)))); }
  at(m: number | null, a: number, b: number, which: 'cross' | 'head') { const l = which === 'cross' ? this.cross : this.head; if (m == null || m < a || m > b) { l.setAttribute('visibility', 'hidden'); return; } const x = String(this.x(m, a, b)); l.setAttribute('x1', x); l.setAttribute('x2', x); l.setAttribute('visibility', 'visible'); }
  mark(run: Run, i: number, a: number, b: number) { this.dots.replaceChildren(...(i < 0 ? [] : this.series.map((q) => s('circle', { cx: this.x(run.x[i], a, b), cy: this.y(run[q.key][i]), r: 4, fill: q.color, class: 'dotm' })))); }
  get node() { return this.svg; } get names() { return this.series; } get u() { return this.unit; }
}
/** Result, key numbers and three charts along the road. While a ride is watched for the first time they only show what has happened so far. */
export class Telemetry {
  el = h('aside', { class: 'panel right', 'aria-label': 'Ride data' }); private charts: Chart[]; private run: Run | null = null; private old: Run | null = null; private a = -80; private b = 120; private outcome = h('h2'); private cause = h('p', { class: 'cause' }); private table = h('table', { class: 'sum' }); private tip = h('div', { class: 'tip', hidden: true }); private keep: HTMLButtonElement; private nums = h('div', { class: 'nums', hidden: true }); private kept = h('p', { class: 'note' });
  /** Moments watched, whether the user asked for the rest, and whether the outcome is out. */ private n = 0; private all = false; private over = false; private drawn: { run: Run | null; old: Run | null; n: number; all: boolean; over: boolean; at: number } = { run: null, old: null, n: 0, all: false, over: false, at: 0 };
  constructor(private seek: (t: number) => void) {
    this.charts = [new Chart('Speed, km/h', 'km/h', [{ key: 'v', name: 'Speed', color: REAR }], [40, 60, 80, 100, 120, 160, 200], null), new Chart('Lean, degrees', '°', [{ key: 'lean', name: 'Lean', color: REAR }], [20, 30, 40, 60, 80], null), new Chart('Grip used, %', '%', [{ key: 'useF', name: 'Front', color: FRONT }, { key: 'useR', name: 'Rear', color: REAR }], [100], 100, 112)];
    this.keep = h('button', { type: 'button', onclick: () => { this.old = this.old ? null : this.run; } }, 'Keep this ride to compare'); const show = h('button', { type: 'button', class: 'quiet', 'aria-expanded': 'false', onclick: () => { this.nums.hidden = !this.nums.hidden; show.setAttribute('aria-expanded', String(!this.nums.hidden)); show.textContent = this.nums.hidden ? 'Show the numbers' : 'Hide the numbers'; this.draw(); } }, 'Show the numbers');
    const plots = h('div', { class: 'plots' }, ...this.charts.map((c) => c.el), this.tip); this.el.append(h('header', {}, h('div', { class: 'head' }, this.outcome), this.cause), h('div', { class: 'scroll' }, this.table, h('div', { class: 'keep' }, this.keep, this.kept), plots, show, this.nums));
    const idx = (e: PointerEvent, n: number) => { const r = this.run; if (!r || !n) return -1; const c = this.charts[0].node.getBoundingClientRect(), m = this.a + (((e.clientX - c.left) / c.width) * W - L) / (W - L - R) * (this.b - this.a); let k = 0, bd = 1e9; for (let i = 0; i < n; i++) { const d = Math.abs(r.x[i] - m); if (d < bd) { bd = d; k = i; } } return k; };
    const go = (e: PointerEvent) => { const i = idx(e, this.run?.n ?? 0); if (i >= 0) { this.whole(); this.seek(this.run!.t[i]); } };
    plots.addEventListener('pointermove', (e) => { if (e.buttons & 1) go(e); const i = idx(e, this.run ? this.lit : 0), r = this.run!; if (i < 0) return; for (const c of this.charts) { c.at(r.x[i], this.a, this.b, 'cross'); c.mark(r, i, this.a, this.b); } const row = (col: string, v: string, n: string) => { const k = h('i'); k.style.background = col; return h('div', {}, k, h('b', {}, v), h('span', {}, n)); }; this.tip.replaceChildren(h('small', {}, r.x[i] < 0 ? `${Math.round(-r.x[i])} m before the bend` : r.x[i] <= r.bend ? `${Math.round(r.x[i])} m into the bend` : `${Math.round(r.x[i] - r.bend)} m after the bend`), row(REAR, `${r.v[i].toFixed(0)} km/h`, 'speed'), row(REAR, `${r.lean[i].toFixed(0)}°`, 'lean'), row(FRONT, `${r.useF[i].toFixed(0)}%`, 'front grip'), row(REAR, `${r.useR[i].toFixed(0)}%`, 'rear grip')); this.tip.hidden = false; const box = plots.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top; this.tip.style.transform = `translate(${x > box.width / 2 ? x - 148 : x + 14}px, ${Math.min(box.height - 118, Math.max(0, y - 50))}px)`; });
    plots.addEventListener('pointerleave', () => { this.tip.hidden = true; for (const c of this.charts) { c.at(null, 0, 1, 'cross'); c.mark(this.run!, -1, 0, 1); } }); plots.addEventListener('pointerdown', go);
  }
  get hasKept() { return !!this.old; } get keptRun() { return this.old; }
  forget() { this.old = null; }
  get current() { return this.run; } get isWhole() { return this.all; }
  /** A new ride, or more of the one being ridden. Nothing of it shows until `reveal` says how far it has been watched. */
  set(run: Run) { this.run = run; this.n = 0; this.all = this.over = false; }
  /** The user moved through the ride by hand, so the charts may show the rest of it. */
  whole() { this.all = true; }
  /** The ride has been watched up to `t`. `over` lets the outcome out. Called every frame; redraws a few times a second at most. */
  reveal(t: number, over: boolean) {
    const r = this.run; if (!r) return; this.over = over; if (over) this.n = r.n; else while (this.n < r.n && r.t[this.n] <= t) this.n++;
    if (this.el.inert) return; this.open(r);
    const d = this.drawn, turned = d.run !== r || d.old !== this.old || d.all !== this.all || d.over !== over; if (turned || (d.n !== this.n && performance.now() - d.at > 250)) this.draw();
  }
  /** How many moments the charts show. */
  private get lit() { return this.all ? this.run!.n : this.n; }
  private open(r: Run) { const n = this.lit; for (const c of this.charts) c.upTo(n === r.n ? null : n ? r.x[n - 1] : -1e4, this.a, this.b); }
  private draw() {
    const r = this.run; if (!r) return; this.drawn = { run: r, old: this.old, n: this.n, all: this.all, over: this.over, at: performance.now() }; const v = this.over ? verdict(r) : null, seen = sums(r, this.n); this.outcome.textContent = v?.title ?? 'Ride data'; this.outcome.className = v?.bad ? 'bad' : ''; this.cause.textContent = v ? v.cause : 'The result comes when the ride ends.';
    [this.a, this.b] = stretch(this.over ? r : { ...r, road: undefined }); const was = this.old === r ? null : this.old; for (const c of this.charts) c.draw(r, was, this.a, this.b, this.all ? r : seen, this.over); this.open(r);
    const numbers = (q: Run, by: Run) => [...figures(q, this.over || q === this.old), ...(this.over && by.road ? roadFigures(q) : [])], o = this.old, mine = numbers(seen, r), his = o && numbers(o, r); this.table.replaceChildren(h('thead', {}, h('tr', {}, h('td', {}), h('th', { scope: 'col' }, o ? 'This ride' : ''), o && h('th', { scope: 'col' }, 'Kept ride'))), h('tbody', {}, ...mine.map(([name, x], i) => h('tr', {}, h('th', { scope: 'row' }, name), h('td', {}, x), his && h('td', { class: 'was' }, his[i][1]))))); this.table.classList.toggle('cmp', !!o);
    this.keep.textContent = o ? 'Forget the kept ride' : 'Keep this ride to compare'; this.keep.disabled = !o && !this.over; this.keep.title = this.keep.disabled ? 'You can keep a ride once it has ended' : ''; this.kept.textContent = o ? `Grey lines: ${o.note}` : ''; this.fillNums(seen);
  }
  private fillNums(r: Run) { if (this.nums.hidden) return; const rows: HTMLElement[] = []; let next = this.a; for (let i = 0; i < r.n; i++) if (r.x[i] >= next && r.x[i] <= this.b) { rows.push(h('tr', {}, ...[r.x[i], r.v[i], r.lean[i], r.useF[i], r.useR[i]].map((v) => h('td', {}, v.toFixed(0))))); next = Math.floor(r.x[i] / 10) * 10 + 10; } this.nums.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ...['m', 'km/h', 'Lean', 'Front %', 'Rear %'].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows))); }
  play(x: number) { for (const c of this.charts) c.at(x, this.a, this.b, 'head'); }
}
