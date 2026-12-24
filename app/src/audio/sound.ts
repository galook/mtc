import './sound.css';
import { h, s } from '../app/dom';
import { ask } from '../net';
import file from './real.bin?url';
import { unpack } from './real';
import { Scene, type Moment } from './scene';
import { HEAD, P } from './synth';
import worklet from './worklet.ts?worker&url';

const KEY = 'sound';
const SPEAKER = 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z', WAVES = 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11', CROSS = 'M16 9.5l5 5M21 9.5l-5 5';

/**
 * Plays what `Scene` hears at the playhead. Browsers keep a page silent until it is clicked or a key is pressed, so the sound
 * card is only opened then, and nothing is said about it. The synthesiser runs on the browser's sound thread and fades out by
 * itself when the pictures stop coming, which covers the map, a hidden tab and a page busy working out a ride.
 */
export class Sound {
  /** Mute button and volume, to be put anywhere */ readonly el: HTMLElement;
  private volume = 0.7; private muted = false; private ctx: AudioContext | null = null; private node: AudioWorkletNode | null = null; private scene = new Scene(); private last = 0; private playing = false; private sleep = 0; /** The browser has let sound out at least once */ private allowed = false; /** This click is the first one, see `press` */ private first = false;
  private button = h('button', { type: 'button', class: 'round', onclick: () => this.press() }); private slider = h('input', { type: 'range', min: '0', max: '1', step: '0.02', 'aria-label': 'Volume' });

  constructor() {
    try { const q = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (q.volume >= 0 && q.volume <= 1) this.volume = q.volume; this.muted = q.muted === true; } catch { /* private window or old data: start as new */ }
    this.slider.addEventListener('input', () => { this.volume = Number(this.slider.value); this.muted = this.volume === 0; this.show(); }); this.slider.addEventListener('change', () => this.keep());
    this.el = h('div', { class: 'sound', hidden: typeof AudioWorkletNode === 'undefined' }, this.button, this.slider); this.show(); for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, this.touched, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.playing = false; this.rest(); } });
  }
  /** Once per picture, also when there is nothing to hear. */
  frame(now: number, m: Moment | null) {
    const dt = Math.min(0.25, (now - this.last) / 1000), on = !!m && this.scene.hear(m, dt) && !this.muted && this.volume > 0; this.last = now; if (!this.node || (!on && !this.playing)) return; // silent already
    const { out, hits, jumped } = this.scene; if (on && !this.playing) { clearTimeout(this.sleep); this.start(); } this.playing = on; if (!on) this.rest(); if (this.ctx!.state !== 'running') return; // still waking up: what it misses is not made up for later
    const say = new Float32Array(HEAD + (on ? hits.length : 0)); say[0] = on && jumped ? 1 : 0; say.set(out, 1); say[1 + P.open] = on ? 1 : 0; say[1 + P.volume] = this.volume ** 2; if (on) say.set(hits, HEAD); this.node.port.postMessage(say, [say.buffer]);
  }
  /** For looking at from the console: what the synthesiser was told last, and whether the sound card runs. */
  get told() { return this.scene.out; }
  get state() { return this.ctx?.state ?? 'none'; }

  /** Give the sound card back after half a minute of silence. Not sooner: waking it takes a few tenths of a second, longer on a busy machine, and silence costs next to nothing. */
  private rest() { clearTimeout(this.sleep); this.sleep = window.setTimeout(() => { if (!this.playing) void this.ctx?.suspend(); }, 30000); }
  private start() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().then(() => { this.allowed = true; if (!this.playing) this.rest(); }, () => {}); }
  private touched = (e: Event) => {
    if (e.type !== 'pointerup') this.first = !this.ctx && this.button.contains(e.target as Node); if (this.ctx) { if (!this.allowed || this.playing) this.start(); return; }
    if (this.el.hidden) return; // an old browser, or a page not served securely: no sound and no button
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 })); this.rest(); this.allowed = ctx.state === 'running';
    ctx.audioWorklet.addModule(worklet).then(() => { this.node = new AudioWorkletNode(ctx, 'ride', { numberOfInputs: 0, outputChannelCount: [2] }); this.node.connect(ctx.destination); return this.learn(this.node); }).catch((x) => console.error('No sound:', x));
  };
  /** The recordings come after the synthesiser. Without them the exhaust, the wind and the tyres are still heard. */
  private async learn(node: AudioWorkletNode) { try { const real = await ask(file, (b) => b.arrayBuffer().then(unpack)); if (real) node.port.postMessage(real, real.pieces.map((p) => p.sound.buffer)); } catch (x) { console.warn('The recorded sounds are missing:', x); } }
  /** The click that first lets sound out is meant to do just that, so on the button it does not also mute. */
  private press() { const first = this.first; this.first = false; if (first && !this.muted) return; this.muted = !this.muted; if (!this.muted && this.volume === 0) this.volume = 0.7; this.keep(); this.show(); }
  private keep() { try { localStorage.setItem(KEY, JSON.stringify({ volume: this.volume, muted: this.muted })); } catch { /* nothing to be done */ } }
  private show() {
    const off = this.muted || this.volume === 0; this.button.replaceChildren(s('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: SPEAKER }), s('path', { d: off ? CROSS : WAVES })));
    this.button.setAttribute('aria-label', off ? 'Turn the sound on' : 'Mute'); this.button.title = off ? 'Turn the sound on' : 'Mute'; this.slider.value = String(this.volume); this.slider.style.setProperty('--f', `${this.volume * 100}%`); this.el.toggleAttribute('data-off', off);
  }
}
