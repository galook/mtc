import type { Mode, PlayerInput } from '../sim';
import { ask, asked, type Detail } from '../quality';
import { h, icon, s } from './dom';
import './touch.css';

/** A phone, upright or on its side. Everything laid out for it hangs on the class `small`. */
const SMALL = '(max-width: 720px), (max-height: 500px) and (pointer: coarse)';
/** How far a thumb travels from rest to full, in pixels. */
const REACH = 60;
/** Lean of the phone that counts as a full push on the bars, and how much is ignored around level, in degrees. */
const TILT = 24, LEVEL = 2;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Thumb travel to control: nothing right at the start, gentle at first, all of it at the end. The curve is the gamepad's. */
export function ease(x: number, dead = 0.08): number { const d = clamp((Math.abs(x) - dead) / (1 - dead), 0, 1); return Math.sign(x) * d * (0.4 + 0.6 * d); }

/** How far the right edge of the picture hangs below the left one, in degrees, however the phone is held. `beta` and `gamma` come from the browser, `turn` is the angle the picture is turned by. */
export function tiltOf(beta: number, gamma: number, turn: number): number {
  const r = Math.PI / 180, b = beta * r, g = gamma * r, a = turn * r, x = Math.cos(b) * Math.sin(g), y = -Math.sin(b); // the pull of gravity along the phone's own axes
  return Math.asin(clamp(x * Math.cos(a) - y * Math.sin(a), -1, 1)) / r;
}
export const tiltSteer = (deg: number) => ease(deg / TILT, LEVEL / TILT);

const idle = (): PlayerInput => ({ steer: 0, throttle: 0, brake: 0, rear: 0, hang: 0 }), PARTS = Object.keys(idle()) as (keyof PlayerInput)[];
/** Keys, gamepad and thumbs all write to one input, and whichever asks for more wins. The ride reads it as before. */
export function share(input: PlayerInput, thumbs: PlayerInput) {
  const keys = { ...input }; for (const k of PARTS) Object.defineProperty(input, k, { get: () => (Math.abs(thumbs[k]) > Math.abs(keys[k]) ? thumbs[k] : keys[k]), set: (v: number) => { keys[k] = v; }, enumerable: true, configurable: true });
}

const draw = (d: string) => s('svg', { viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d }));
const GROW = 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7', EYE = 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z';

/** One thumb. The base comes to where the thumb lands, so nobody has to look for it, but never so close to an edge that the travel runs out. */
class Thumb {
  private id = -1; private x = 0; private y = 0; zone: HTMLElement;
  constructor(name: string, private base: HTMLElement, private knob: HTMLElement, private along: 'x' | 'y', private on: (v: number) => void, private start: () => void) {
    this.zone = h('div', { class: `zone ${name}` }, base); const z = this.zone;
    z.addEventListener('pointerdown', (e) => { if (this.id >= 0 || e.button > 0) return; this.id = e.pointerId; try { z.setPointerCapture(e.pointerId); } catch { /* the finger is gone again */ } this.land(e); this.move(e); this.start(); });
    z.addEventListener('pointermove', (e) => { if (e.pointerId === this.id) this.move(e); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) z.addEventListener(t, (e) => { if (e.pointerId === this.id) this.let(); });
  }
  private land(e: PointerEvent) {
    const b = this.base, z = this.zone.getBoundingClientRect(); b.style.transition = 'none'; b.style.translate = ''; const r = b.getBoundingClientRect(), w = r.width / 2, t = r.height / 2;
    const x = r.left + w, y = r.top + t; // where it rests, which is always allowed
    this.x = clamp(e.clientX, Math.min(x, z.left + w + 8), Math.max(x, z.right - w - 8)); this.y = clamp(e.clientY, Math.min(y, z.top + t), Math.max(y, z.bottom - t - 8));
    b.style.translate = `${this.x - x}px ${this.y - y}px`; b.classList.add('held');
  }
  private move(e: PointerEvent) { const v = clamp((this.along === 'x' ? e.clientX - this.x : this.y - e.clientY) / REACH, -1, 1); this.show(v); this.on(ease(v)); }
  /** Puts the knob where the control stands, -1 to 1. */
  show(v: number) { this.knob.style.translate = this.along === 'x' ? `${v * REACH}px` : `0 ${-v * REACH}px`; this.base.style.setProperty('--v', String(v)); }
  get held() { return this.id >= 0; }
  let() { this.id = -1; this.base.style.transition = ''; this.base.style.translate = ''; this.base.classList.remove('held'); this.show(0); this.on(0); }
}

/** Two fingers on the picture bring the camera closer or further, by sending it the turns of a mouse wheel. */
function pinch(stage: HTMLElement, canvas: HTMLElement) {
  const at = new Map<number, [number, number]>(); let gap = 0, both = false; const wide = () => { const [a, b] = [...at.values()]; return Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])); };
  stage.addEventListener('pointerdown', (e) => { if (e.target !== canvas || e.pointerType !== 'touch') return; at.set(e.pointerId, [e.clientX, e.clientY]); if (at.size > 1) { both = true; gap = wide(); e.stopPropagation(); } }, true);
  stage.addEventListener('pointermove', (e) => { if (!at.has(e.pointerId)) return; at.set(e.pointerId, [e.clientX, e.clientY]); if (!both) return; e.stopPropagation(); if (at.size < 2) return; const g = wide(); canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 1000 * Math.log(gap / g), cancelable: true })); gap = g; }, true);
  for (const t of ['pointerup', 'pointercancel'] as const) stage.addEventListener(t, (e) => { if (at.delete(e.pointerId) && !at.size) both = false; }, true);
}

/** off: watching. ready: set up and waiting for a thumb. go: riding. rest: stopped on the way. */
type State = 'off' | 'ready' | 'go' | 'rest';
interface Parts {
  ride: HTMLElement; stage: HTMLElement; canvas: HTMLElement; hint: HTMLElement;
  /** The row of camera choices */ views: HTMLElement; /** The settings, where the choices for this device go */ settings: HTMLElement;
  /** Holds the ride, or lets it run on */ hold: (on: boolean) => void;
}

/** Riding with two thumbs, and what a small screen needs around it. */
export class Touch {
  readonly input = idle(); private state: State = 'off'; private on = false; private mode: Mode = 'auto'; private shared: PlayerInput | null = null; private drawer = false; private lean: number | null = null;
  private steer: Thumb; private lever: Thumb; private pause: HTMLButtonElement; private tilt = h('input', { type: 'checkbox', onchange: () => this.tilting(this.tilt.checked) }); private tiltNote = h('p', { class: 'note', 'aria-live': 'polite' });

  constructor(private p: Parts) {
    const I = this.input, go = () => this.go(), knob = () => h('i', { class: 'knob' }), a = knob(), b = knob();
    this.steer = new Thumb('steer', h('div', { class: 'base', 'aria-hidden': 'true' }, h('span', {}, 'Left'), a, h('span', {}, 'Right')), a, 'x', (v) => (I.steer = v), go);
    this.lever = new Thumb('lever', h('div', { class: 'base', 'aria-hidden': 'true' }, h('span', {}, 'Throttle'), h('em'), b, h('span', {}, 'Brake')), b, 'y', (v) => { I.throttle = Math.max(0, v); I.brake = Math.max(0, -v); }, go);
    const rear = h('button', { type: 'button', class: 'rear' }, 'Rear brake'), press = (on: boolean) => { I.rear = on ? 0.6 : 0; rear.classList.toggle('held', on); };
    rear.addEventListener('pointerdown', (e) => { try { rear.setPointerCapture(e.pointerId); } catch { /* the finger is gone again */ } press(true); go(); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) rear.addEventListener(t, () => press(false));
    this.pause = h('button', { type: 'button', class: 'glass round', onclick: () => this.set(this.state === 'rest' ? 'ready' : 'rest') });
    const view = h('button', { type: 'button', class: 'glass round', 'aria-label': 'Switch between behind the bike and the helmet', onclick: () => { const at = (v: string) => p.views.querySelector<HTMLElement>(`[data-v=${v}]`); (at('chase')?.getAttribute('aria-checked') === 'true' ? at('rider') : at('chase'))?.click(); } }, draw(EYE));
    const el = h('div', { class: 'touch' }, this.steer.zone, this.lever.zone, rear, h('button', { type: 'button', class: 'primary on', onclick: () => this.set('ready') }, 'Ride on'), h('div', { class: 'quick' }, this.pause, view)); p.canvas.after(el); // under everything drawn over the picture, so that an open menu covers it
    const foot = p.ride.querySelector<HTMLElement>('.foot'); if (foot) new ResizeObserver(() => p.ride.style.setProperty('--foot', `${foot.offsetHeight}px`)).observe(foot); // "Ride on" stands just above the bar, however many rows that needs
    // a long press, a double tap or a swipe on the controls belongs to the ride, not to the page
    for (const z of [this.steer.zone, this.lever.zone, rear]) { z.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false }); z.addEventListener('contextmenu', (e) => e.preventDefault()); }
    document.addEventListener('gesturestart', (e) => { if (!p.ride.hidden) e.preventDefault(); }, { passive: false }); pinch(p.stage, p.canvas);
    addEventListener('keydown', () => this.go()); document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'go') this.set('rest'); });
    const wake = (e: PointerEvent) => { if (e.pointerType === 'touch') this.wake(); }; if (matchMedia('(pointer: coarse)').matches) this.wake(); else addEventListener('pointerdown', wake, true);
    const small = matchMedia(SMALL), fit = () => document.documentElement.classList.toggle('small', small.matches); small.addEventListener('change', fit); fit();
    const meta = document.querySelector<HTMLMetaElement>('meta[name=viewport]'); if (meta && !/viewport-fit/.test(meta.content)) meta.content += ',viewport-fit=cover'; // the picture runs under the notch, the controls stay clear of it
    this.choices(); this.set('off');
  }
  /** The controls appear once there is a finger to use them. */
  private wake() { this.on = true; document.documentElement.classList.add('touches'); }

  /** Choices that belong to this device rather than to the ride. */
  private choices() {
    const p = this.p, now = asked(), pick = h('select', { 'aria-label': 'Picture detail', onchange: () => { ask(pick.value as Detail); const u = new URL(location.href); u.searchParams.delete('detail'); history.replaceState(history.state, '', u); location.reload(); } }, ...([['auto', 'Automatic'], ['light', 'Light'], ['full', 'Full']] as const).map(([v, t]) => h('option', { value: v }, t))); pick.value = now;
    const body = h('div', { class: 'body' }, h('label', { class: 'row pick' }, h('span', {}, 'Picture detail'), pick), h('p', { class: 'note' }, 'Light downloads less and needs less memory. Changing it loads the page again.')), root = document.documentElement;
    if ('DeviceOrientationEvent' in window) body.append(h('label', { class: 'check tilt' }, this.tilt, 'Steer by tilting the phone'), this.tiltNote);
    if (document.fullscreenEnabled) {
      const full = h('button', { type: 'button', class: 'round full', onclick: () => { (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen({ navigationUI: 'hide' })).catch(() => {}); } }, draw(GROW)), name = () => { const on = !!document.fullscreenElement; full.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); full.setAttribute('aria-pressed', String(on)); }; name(); document.addEventListener('fullscreenchange', name);
      (p.ride.querySelector('.tools') ?? p.ride.querySelector('.dock'))?.append(full);
    } else if (/iPhone|iPod/.test(navigator.userAgent)) body.append(h('p', { class: 'note' }, 'For a full-screen picture on an iPhone, open the Share menu and choose Add to Home Screen.'));
    p.settings.append(h('details', {}, h('summary', {}, 'This device'), body));
  }

  private feel = (e: DeviceOrientationEvent) => { if (e.beta === null || e.gamma === null) return; this.lean = tiltOf(e.beta, e.gamma, /* 90 with the top edge on the left */ (window as { orientation?: number }).orientation ?? screen.orientation?.angle ?? 0); if (!this.steer.held) { const v = tiltSteer(this.lean); this.input.steer = v; this.steer.show(clamp(this.lean / TILT, -1, 1)); } };
  /** Apple asks the user first, and only straight after a tap. */
  private async tilting(on: boolean) {
    removeEventListener('deviceorientation', this.feel); this.input.steer = 0; this.steer.show(0); this.lean = null; this.tiltNote.textContent = ''; document.documentElement.classList.toggle('tilts', on); if (!on) return;
    const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }, no = (t: string) => { this.tilt.checked = false; this.tilting(false); this.tiltNote.textContent = t; };
    try { if (D.requestPermission && (await D.requestPermission()) !== 'granted') return no('The phone did not allow motion sensing for this page.'); } catch { return no('The phone did not allow motion sensing for this page.'); }
    addEventListener('deviceorientation', this.feel); setTimeout(() => { if (this.tilt.checked && this.lean === null) no(isSecureContext ? 'This device reports no tilt.' : 'Tilt works only on a secure page (https).'); }, 1500);
  }

  private go() { if (this.state === 'ready') this.set('go'); }
  private set(st: State) {
    this.state = st; this.p.ride.dataset.touch = st; if (st === 'off') { this.steer.let(); this.lever.let(); return; }
    this.p.hold(st !== 'go'); this.p.hint.hidden = st !== 'ready'; this.pause.replaceChildren(icon(st === 'rest' ? 'play' : 'pause')); this.pause.setAttribute('aria-label', st === 'rest' ? 'Ride on' : 'Pause');
    if (st === 'ready') this.p.hint.textContent = `${this.mode === 'assist' ? `The bike follows the road. ${this.tilt.checked ? 'Tilt the phone' : 'Your left thumb'} moves you across the lane` : `Nobody follows the road for you. ${this.tilt.checked ? 'Tilt the phone' : 'Push your left thumb'} to the side you want to turn, and let go to come upright`}. Right thumb: up for throttle, down to brake. Touch a control to set off.`;
  }

  /** A new ride. Yours waits until a thumb is on the controls, because the bike starts at speed. */
  begin(input: PlayerInput, mode: Mode) {
    if (this.shared !== input) { share(input, this.input); this.shared = input; } this.mode = mode; if (this.on) this.set(mode === 'auto' ? 'off' : this.open ? 'rest' : 'ready');
  }
  /** Something over the picture wants the ride to stand still, or has gone again. False when nobody rides by touch. */
  wait(on: boolean) { if (this.state === 'off') return false; this.set(on ? 'rest' : 'ready'); return true; }
  private get open() { return /\bopen-(left|right)\b/.test(this.p.ride.className); }
  /** Once per frame: whether the user is in control. Opening the settings stops the ride until they close. */
  frame(riding: boolean) {
    if (this.state === 'off') return; if (!riding) return this.set('off'); const open = this.open;
    if (open !== this.drawer) { this.drawer = open; if (open && this.state !== 'rest') this.set('rest'); else if (!open && this.state === 'rest') this.set('ready'); }
  }
}
