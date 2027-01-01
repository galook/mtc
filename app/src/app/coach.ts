import './coach.css';
import type { Conditions } from '../physics/conditions';
import { Ghost, Shadow, type Moment } from '../render/ghost';
import { Markers } from '../render/markers';
import type { View } from '../render/view';
import { applyConditions, type Mode, type Simulation } from '../sim';
import type { Place } from '../world/place';
import { advise, Best, Cues, firmly, ownPlan, rideKey, SAY, timeAt, type Asked, type Cue } from './cues';
import { h, segmented } from './dom';
import { isRiding } from './keys';

type Who = 'computer' | 'best' | 'off';
interface Wants { cues: boolean; line: boolean; ghost: Who }
const FIRST: Record<'assist' | 'raw', Wants> = { assist: { cues: true, line: true, ghost: 'computer' }, raw: { cues: false, line: false, ghost: 'off' } };
const KEYS: Record<'assist' | 'raw', [string[], string][]> = {
  assist: [[['W'], 'throttle'], [['S'], 'brake'], [['A', 'D'], 'move across the lane'], [['P'], 'pause'], [['R'], 'start again']],
  raw: [[['W'], 'throttle'], [['S'], 'front brake'], [['Space'], 'rear brake'], [['A', 'D'], 'lean, tap to keep a lean, held too long you fall'], [['Q', 'E'], 'hang off'], [['P'], 'pause'], [['R'], 'start again']],
};
const PREFS = 'turn-sim.coach';
const store = (() => { try { return localStorage; } catch { return null; } })(), sec = (t: number) => `${t.toFixed(1)} s`;
const put = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };

/** Helps someone ride the bend: waits until they are ready, says when to brake and how fast to go, shows a ride to chase, and afterwards says what to change. It only talks; the bike does what the keys and the tyres make it do. */
export class Coach {
  /** Keys and countdown before a ride */ card: HTMLElement; /** What to do now, while riding */ cue: HTMLElement; /** Times and advice after a ride */ notes: HTMLElement; /** What of this to show */ switches: HTMLElement;
  private title = h('h2', {}, 'Paused'); private keys = h('dl', { class: 'keys' }); private start = h('button', { type: 'button', class: 'primary', onclick: () => this.go() }, 'Start'); private count = h('b', { class: 'count' }); private plan = h('p'); private ask = h('div', { class: 'ask' }); private act = h('b'); private to = h('span'); private far = h('i'); private bar = h('em', {}, this.far); private gap = h('small'); private times = h('p', { class: 'times' }); private says = h('p'); private kept: Best = new Best(store); private pick: ReturnType<typeof segmented<Who>>; private boxC: HTMLInputElement; private boxL: HTMLInputElement;
  private ghost = new Ghost(); private marks = new Markers(); private wants: Record<'assist' | 'raw', Wants>; private sim: Simulation | null = null; private mode: Mode = 'auto'; /** card: waits for the player. count: about to set off. rest: paused on the way. */ private phase: 'card' | 'count' | 'ride' | 'rest' = 'ride'; private left = 0; /** Every button of the gamepad has been let go since the pause began */ private free = false; private cues: Cues | null = null; private line!: Simulation['line']; private asked: Asked[] = []; private last = ''; private key = ''; private shadow: { key: string; ride: Shadow } | null = null; private best: Moment[] | null = null; private over = false; private slowmo = false; private look = 0; /** The ride's clock at the last look, so a pause teaches the cues nothing */ private seen = 0; private lastCue: Cue | null = null;
  constructor(private view: View, private again: () => void) {
    this.wants = structuredClone(FIRST); try { const w = JSON.parse(store?.getItem(PREFS) ?? '{}'); for (const m of ['assist', 'raw'] as const) Object.assign(this.wants[m], w?.[m]); } catch { /* start with the usual settings */ }
    const box = (label: string, k: 'cues' | 'line') => { const i = h('input', { type: 'checkbox', onchange: () => this.want({ [k]: i.checked }) }); return [h('label', { class: 'check' }, i, label), i] as const; }, [cl, c] = box('Braking cues', 'cues'), [ll, l] = box('Line on the road', 'line'); this.boxC = c; this.boxL = l;
    this.pick = segmented<Who>('Ghost', [['computer', 'Computer'], ['best', 'My best'], ['off', 'Off']], 'computer', (v) => this.want({ ghost: v }));
    this.card = h('div', { class: 'ready', hidden: true }, h('div', { class: 'how-to' }, this.title, this.keys, this.start, h('small', {}, 'or press any riding key')), this.count, this.plan);
    this.ask.append(this.act, this.to); this.cue = h('div', { class: 'cue', hidden: true }, this.ask, this.bar, this.gap);
    this.notes = h('div', { class: 'advice', hidden: true, role: 'status' }, this.times, this.says, h('button', { type: 'button', onclick: () => this.again() }, 'Ride again (R)'));
    const pop = h('div', { class: 'choices', hidden: true }, cl, ll, h('div', { class: 'who' }, h('span', {}, 'Ride against'), this.pick.el)), open = (on: boolean) => { pop.hidden = !on; b.setAttribute('aria-expanded', String(on)); }, b = h('button', { type: 'button', 'aria-expanded': 'false', onclick: () => open(!!pop.hidden) }, 'Guides');
    this.switches = h('div', { class: 'guides', hidden: true }, b, pop); addEventListener('pointerdown', (e) => { if (!this.switches.contains(e.target as Node)) open(false); }, true); this.switches.addEventListener('keydown', (e) => { if (e.key === 'Escape') { open(false); b.focus(); e.stopPropagation(); } });
    view.root.add(this.ghost.group, this.marks.group);
    addEventListener('keydown', (e) => { if (!this.still || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !this.card.offsetParent || /INPUT|SELECT|TEXTAREA|BUTTON/.test((e.target as HTMLElement).tagName ?? '')) return; if (isRiding(e) || e.key === 'Enter') { e.preventDefault(); this.go(); } });
  }
  private get w(): Wants { return this.wants[this.mode === 'raw' ? 'raw' : 'assist']; }
  /** Puts everything where the ride screen has room for it. */
  mount(stage: HTMLElement, dock: HTMLElement) { (stage.querySelector('.over') ?? stage).append(this.cue, this.card); (stage.querySelector('.result .notes') ?? stage).append(this.notes); (dock.querySelector('.tools') ?? dock.lastElementChild!).append(this.switches); }
  private want(o: Partial<Wants>) { Object.assign(this.w, o); try { store?.setItem(PREFS, JSON.stringify(this.wants)); } catch { /* works without */ } this.apply(); }
  private apply() {
    const S = this.sim, on = this.mode !== 'auto' && !!S, w = this.w; this.switches.hidden = !on; this.boxC.checked = w.cues; this.boxL.checked = w.line; const [, mine] = this.pick.el.children as any as HTMLButtonElement[]; mine.disabled = !this.best; mine.title = this.best ? '' : 'Finish this bend once to ride against yourself'; this.pick.set(this.chase); this.marks.group.visible = on && w.line;
    if (!on || this.chase === 'off') this.ghost.hide(); else { this.ghost.load(applyConditions(S!.c)).catch((e) => console.error(e)); if (this.chase === 'computer' && this.shadow?.key !== this.key) this.shadow = { key: this.key, ride: new Shadow(S!) }; }
  }
  /** Whose ride is on the road: your own best only once there is one. */
  private get chase(): Who { return this.w.ghost === 'best' && !this.best ? 'computer' : this.w.ghost; }
  private get track(): Moment[] | null { return this.chase === 'best' ? this.best : this.chase === 'computer' ? this.shadow?.ride.track ?? null : null; }

  /** A ride has just been set up. The first one in a new place, way of riding or weather waits for the player; after that it starts almost at once. */
  begin(S: Simulation, mode: Mode, place: Place, back: boolean) {
    this.sim = S; this.mode = mode; this.over = false; this.notes.hidden = this.cue.hidden = true; if (mode === 'auto') { this.phase = 'ride'; this.card.hidden = true; this.last = ''; this.apply(); return; }
    const c: Conditions = S.c, k = S.corner, { lat, lon } = place.frame; const whole = (S as { extent?: string }).extent === 'road' ? ',road' : ''; this.key = rideKey(`${lat.toFixed(4)},${lon.toFixed(4)},${k.left === back ? 'R' : 'L'}${Math.round(k.angle * 10)}${whole}`, back, mode, c); this.best = this.kept.ride(this.key);
    this.line = ownPlan(S); this.cues = new Cues(this.line, S.startIndex, S.road.ds); this.asked = []; this.seen = S.time; this.slowmo = false; this.lastCue = null; const G = this.view.ground; this.marks.set(this.line, this.cues.zones, S.road, S.startIndex, S.line.n, (x, y) => G.height(x, y), c.traffic); if (!S.samples.length) S.tick(0.001); // one moment to draw while waiting
    const known = this.last === this.key, z = this.cues.zones[0]; this.last = this.key; this.keys.replaceChildren(...KEYS[mode].flatMap(([ks, t]) => [h('dt', {}, ...ks.map((q) => h('kbd', {}, q))), h('dd', {}, t)]));
    this.plan.textContent = z && this.w.cues ? `First: brake in ${Math.round((z.from - S.startIndex) * S.road.ds)} m, down to ${Math.round(z.v * 3.6)} km/h.` : ''; const thumbs = document.documentElement.classList.contains('touches'); /* riding by touch waits for the first thumb by itself */ this.phase = thumbs ? 'ride' : known ? 'count' : 'card'; this.left = known ? 0.7 : 0; this.card.hidden = thumbs; this.apply(); this.paint();
  }
  /** Before the first ride in a place, while the loading card is still up: the ghost and the marks on the road are there to be drawn once, so that they do not hold up the first ride by hand. */
  async ready(S: Simulation) { try { await this.ghost.load(applyConditions(S.c)); } catch { /* tried again when it is needed */ } if (this.marks.group.children.length) return; const G = this.view.ground, line = ownPlan(S); this.marks.set(line, new Cues(line, S.startIndex, S.road.ds).zones, S.road, S.startIndex, S.line.n, (x, y) => G.height(x, y), S.c.traffic); }
  /** The ride stands still until the player says so. */
  get still() { return this.phase === 'card' || this.phase === 'rest'; }
  /** Stopped on the way, not at the start. */
  get paused() { return this.phase === 'rest'; }
  /** The player is ready, at the start or after a pause. */
  go() { if (!this.still) return; this.phase = 'count'; this.left = 2.1; this.paint(); }
  /** Stops a ride that has set off. It goes on where it was, after the same countdown as at the start. */
  rest() { const S = this.sim; if (this.mode === 'auto' || !S || S.down || S.finished || this.still) return; this.phase = 'rest'; this.free = false; this.plan.textContent = ''; this.card.hidden = false; this.paint(); }
  private paint() { this.title.hidden = this.phase !== 'rest'; put(this.start, this.phase === 'rest' ? 'Ride on' : 'Start'); this.card.classList.toggle('counting', this.phase === 'count'); put(this.count, this.phase === 'count' ? String(Math.max(1, Math.ceil(this.left / 0.7))) : ''); }

  /** Once per frame before a ride: true while it has to stand still. */
  wait(dt: number): boolean {
    if (this.phase === 'ride') return false; if (this.still) { const pressed = !!navigator.getGamepads?.().some((g) => g?.connected && g.buttons.some((b) => b.pressed)); if (!pressed) this.free = true; else if (this.phase === 'card' || this.free) this.go(); } else if (this.phase === 'count') { this.left -= dt; this.paint(); if (this.left <= 0) { this.phase = 'ride'; this.card.hidden = true; } }
    return this.phase !== 'ride';
  }
  /** Every frame, also while waiting: `t` is the moment on screen, `live` whether the player is riding now, `rate` the playback speed. */
  frame(t: number, dt: number, live: boolean, rate: number) {
    const S = this.sim; if (!S || this.mode === 'auto' || !S.samples.length) return; const riding = live && this.phase === 'ride' && !S.finished, sm = S.samples, a = sm[Math.min(sm.length - 1, Math.max(0, live ? sm.length - 1 : Math.round(t * 60)))], bright = 0.75 / this.view.air.exposure; this.marks.bright(bright); this.marks.done.value = a.s;
    if (this.chase === 'computer' && this.shadow) this.shadow.ride.ride(this.phase === 'ride' ? 2.5 : 7, t + 25);
    const tr = this.track; if (tr) this.ghost.show(tr, t, a.pose[0], a.pose[1], dt, bright, this.view.cam.position);
    if (riding && S.time > this.seen) {
      const step = S.time - this.seen; this.seen = S.time; if (rate < 1) this.slowmo = true; const I = S.input, near = S.auto.near; this.asked.push({ t: S.time, brake: I.brake > 0.05 || I.rear > 0.05, gas: I.throttle > 0.2, over: this.mode === 'raw' && Math.abs(I.steer) > 1.02 }); this.lastCue = this.cues!.step(near.i + near.t, S.bike.speed, step, (S as { letGo?: number }).letGo ?? (this.mode === 'raw' ? 60 : 6)); this.say(this.lastCue, S.bike.speed);
      if ((this.look -= dt) < 0) { this.look = 0.2; const at = tr && timeAt(tr, a.s), d = at == null ? null : a.t - at, who = this.chase === 'best' ? 'your best' : 'the computer'; put(this.gap, d == null ? (this.chase === 'computer' && this.shadow?.ride.fell ? 'The computer fell here' : '') : Math.abs(d) < 0.05 ? `Level with ${who}` : `${sec(Math.abs(d))} ${d > 0 ? 'behind' : 'ahead of'} ${who}`); }
      this.cue.hidden = !this.w.cues && !this.gap.textContent; this.ask.hidden = this.bar.hidden = !this.w.cues;
    } else if (this.phase === 'ride' && !riding) { this.cue.hidden = true; if (live && !this.over) { this.over = true; this.finish(); } }
  }
  private say(c: Cue, v: number) {
    const soon = c.act !== 'brake' && c.act !== 'ease' && c.dist < Math.max(30, v * 2.4), to = Math.round(c.to * 3.6), z = c.zone >= 0 ? this.cues!.zones[c.zone] : null; this.ask.dataset.act = soon ? 'soon' : c.act;
    put(this.act, soon ? `Brake in ${Math.max(5, Math.ceil(c.dist / 5) * 5)} m` : SAY[c.act]); put(this.to, soon && z ? `to ${Math.round(z.v * 3.6)} km/h` : c.act === 'brake' ? `${firmly(c.hard)}, to ${to} km/h` : c.act === 'ease' ? `at ${to} km/h` : c.act === 'hold' ? `${to} km/h` : `up to ${to} km/h`);
    this.far.style.transform = `scaleX(${soon ? Math.max(0, Math.min(1, c.dist / 60)) : c.act === 'brake' && z ? Math.max(0, Math.min(1, (v - z.v) / Math.max(1, z.v0 - z.v))) : 0})`;
  }
  private finish() {
    const S = this.sim!, sm = S.samples, made = S.outcome === 'made it', ds = S.road.ds, line = Math.floor(sm[sm.length - 1].s / ds) * ds, /* when the front of the frame crossed the last whole metre, so the time does not depend on the frame rate */ t = timeAt(sm, line) ?? S.time, was = this.kept.time(this.key), counts = made && !this.slowmo, first = counts && this.kept.offer(this.key, t, sm), ref = this.track, at = ref && this.chase === 'computer' ? timeAt(ref, line) : null;
    put(this.times, [made ? sec(t) : '', first ? (was ? `your best by ${(was - t).toFixed(1)} s` : 'your first time here') : was ? `best ${sec(was)}` : '', made && at != null ? `${sec(Math.abs(t - at))} ${t > at ? 'behind' : 'ahead of'} the computer` : '', made && this.slowmo ? 'slow motion, so it does not count' : ''].filter(Boolean).join(', '));
    put(this.says, advise({ samples: sm, asked: this.asked, line: this.line, zones: this.cues!.zones, ds, outcome: S.outcome, cause: S.cause }).join(' ')); this.notes.hidden = !this.times.textContent && !this.says.textContent; if (first) { this.best = this.kept.ride(this.key); const [, mine] = this.pick.el.children as any as HTMLButtonElement[]; mine.disabled = !this.best; mine.title = ''; }
  }
}
