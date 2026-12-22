import './share.css';
import { h, s } from './dom';

/** What is written under the picture. */
export interface Caption { place: string; turn: string; /** km/h */ speed: number; /** degrees, right is positive */ lean: number; credit: string }
export interface Source {
  canvas: HTMLCanvasElement; link: () => string | null; caption: () => Caption;
  /** The sheet opens or closes, so that a ride someone is steering can wait. */ pause: (on: boolean) => void;
  /** Plays the ride from its start and tells how many seconds that takes. 0 when there is nothing to play yet. */ replay: () => number; playing: () => boolean;
}
const ICON = 'M12 15V4M8 7.5L12 3.5l4 4M7 11H5v9h14v-9h-2';
const FILMS = ['video/mp4;codecs=avc1.640033', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

/** Button and sheet that hand out the link to this ride, a picture of the moment on screen and a video of the replay. */
export class Share {
  button = h('button', { type: 'button', class: 'quiet round', title: 'Share this ride', 'aria-label': 'Share this ride', onclick: () => (this.el.hidden ? this.open() : this.close()) }, s('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: ICON })));
  private picture = h('canvas', { role: 'img', 'aria-label': 'Picture of this moment' }); private note = h('p', { class: 'note', 'aria-live': 'polite' }); private address = h('input', { type: 'text', readOnly: true, 'aria-label': 'Link to this ride', onfocus: () => this.address.select() }); private film: HTMLButtonElement;
  el: HTMLElement; private want = false; private shot: Caption | null = null; private reel: { rec: MediaRecorder; out: HTMLCanvasElement } | null = null; private kind = 'MediaRecorder' in window ? FILMS.find((t) => MediaRecorder.isTypeSupported(t)) : undefined;
  constructor(private of: Source) {
    const b = (t: string, on: () => void, show = true) => h('button', { type: 'button', hidden: !show, onclick: on }, t);
    this.film = b('Save video', () => (this.reel ? this.cut() : this.shoot()), !!this.kind);
    this.el = h('section', { class: 'share', role: 'dialog', 'aria-label': 'Share this ride', hidden: true },
      h('div', { class: 'head' }, h('h2', {}, 'Share this ride'), h('button', { type: 'button', class: 'quiet', onclick: () => this.close() }, 'Close')), this.picture,
      h('div', { class: 'copy' }, this.address, b('Copy link', () => this.copy())), this.note,
      h('div', { class: 'chips' }, b('Copy picture', () => this.copyPicture(), 'ClipboardItem' in window), b('Save picture', async () => save(await this.png(), this.pictureName())), this.film, b('Send to an app', () => this.send(), !!navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] }))));
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    // no pictures are drawn in a hidden tab, so the recording waits as well
    document.addEventListener('visibilitychange', () => { const r = this.reel?.rec; if (r && r.state !== 'inactive') document.hidden ? r.pause() : r.resume(); });
  }
  /** Call right after a picture was drawn: only then can it be read back from the graphics card. */
  frame() {
    if (this.want) { this.want = false; this.shot = this.of.caption(); this.draw(this.picture, 1600); }
    if (!this.reel) return; this.draw(this.reel.out); if (!this.of.playing()) this.cut();
  }
  private open() { const l = this.of.link(); if (l === null) return; this.of.pause(true); this.want = true; this.el.hidden = false; this.address.value = `${location.origin}${location.pathname}#${l}`; this.copy(); this.address.focus(); }
  close() { if (this.el.hidden) return; this.cut(); this.el.hidden = true; this.of.pause(false); this.button.focus(); }
  private say(t: string) { this.note.textContent = t; }
  private async copy() {
    const near = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? ' It only opens on this computer, because the app runs here.' : '';
    try { await navigator.clipboard.writeText(this.address.value); this.say(`Link copied.${near}`); } catch { this.address.select(); this.say(`Copy the link from the box.${near}`); }
  }
  private png = () => new Promise<Blob>((ok, no) => this.picture.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
  private name = (end: string) => `${(this.shot?.place ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'ride'}${end}`;
  private pictureName = () => this.name(`-${Math.round(this.shot?.speed ?? 0)}-kmh.png`);
  private async copyPicture() { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.png() })]); this.say('Picture copied.'); } catch { this.say('This browser does not allow copying pictures. Save it instead.'); } }
  private async send() { try { await navigator.share({ title: this.of.caption().place, url: this.address.value, files: [new File([await this.png()], this.pictureName(), { type: 'image/png' })] }); } catch (e) { if ((e as Error).name !== 'AbortError') this.say('Nothing was sent. Copy the link instead.'); } }

  /** Films the replay from its start, at the speed it is played. */
  private shoot() {
    const takes = this.of.replay(), began = performance.now(); if (!takes) { this.say('Finish the ride first, then its replay can be saved.'); return; }
    const out = document.createElement('canvas'), { width: w, height: hh } = this.of.canvas, k = Math.min(1, 1920 / w), bits: Blob[] = []; out.width = Math.round((w * k) / 2) * 2; out.height = Math.round((hh * k) / 2) * 2; this.draw(out); // video needs even sizes
    const rec = new MediaRecorder(out.captureStream(60), { mimeType: this.kind, videoBitsPerSecond: 16e6 }), name = this.name(this.kind!.includes('mp4') ? '.mp4' : '.webm');
    rec.ondataavailable = (e) => { if (e.data.size) bits.push(e.data); }; rec.onerror = () => this.cut(); rec.onstop = () => { this.film.textContent = 'Save video'; if (!bits.length) { this.say('This browser could not record the video.'); return; } save(new Blob(bits, { type: this.kind }), name); this.say(performance.now() - began > takes * 1250 ? 'Video saved. This computer could not keep up while filming, so it plays slower than the ride.' : 'Video saved.'); };
    rec.start(1000); this.reel = { rec, out }; this.film.textContent = 'Stop and save'; this.say('Recording the replay. Keep this tab in front.');
  }
  private cut() { const r = this.reel; this.reel = null; if (r && r.rec.state !== 'inactive') r.rec.stop(); }

  /** The 3D view with the place, speed and lean along the bottom. Gives `to` its size when `min` is set. */
  private draw(to: HTMLCanvasElement, min = 0) {
    const from = this.of.canvas; if (!from.width) return; if (min) { const k = Math.max(1, min / from.width); to.width = Math.round(from.width * k); to.height = Math.round(from.height * k); }
    const g = to.getContext('2d')!, W = to.width, H = to.height, c = this.of.caption(), u = Math.min(W / 1100, H / 620), m = 40 * u, face = (w: number, px: number, f = "'Barlow Semi Condensed', Barlow, sans-serif") => { g.font = `${w} ${px * u}px ${f}`; };
    g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, W, H); const shade = g.createLinearGradient(0, H - 230 * u, 0, H); shade.addColorStop(0, 'rgb(10 10 11 / 0)'); shade.addColorStop(1, 'rgb(10 10 11 / .82)'); g.fillStyle = shade; g.fillRect(0, H - 230 * u, W, 230 * u);
    const lean = Math.round(Math.abs(c.lean)), leans = lean < 2 ? 'upright' : lean > 80 ? 'down' : `${lean}° ${c.lean > 0 ? 'right' : 'left'}`, base = H - 62 * u; let x = W - m;
    g.textAlign = 'right'; for (const [t, unit] of [[leans, ''], [String(Math.round(c.speed)), 'km/h']]) { if (unit) { face(500, 24); g.fillStyle = '#c9c9ce'; g.fillText(unit, x, base); x -= g.measureText(unit).width + 8 * u; } face(500, 60); g.fillStyle = '#fff'; g.fillText(t, x, base); x -= g.measureText(t).width + 44 * u; }
    g.textAlign = 'left'; face(500, 44); g.fillStyle = '#fff'; g.fillText(c.place, m, base - 34 * u, x - m); face(400, 24, 'Barlow, sans-serif'); g.fillStyle = '#c9c9ce'; g.fillText(c.turn, m, base, x - m);
    // the map and photo services ask to be named wherever their work is shown
    face(400, 15, 'Barlow, sans-serif'); g.fillStyle = 'rgb(255 255 255 / .72)'; g.fillText(c.credit, m, H - 20 * u, W - 2 * m);
  }
}
function save(b: Blob, name: string) { const a = h('a', { href: URL.createObjectURL(b), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); }

/** The panel keeps the paint only in its swatches, so read and set it there. */
const swatches = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLButtonElement>('[aria-label="Paint"] button')];
export const paintIn = (panel: HTMLElement) => swatches(panel).find((b) => b.getAttribute('aria-checked') === 'true')?.title ?? 'Red';
export const pickPaint = (panel: HTMLElement, name: string) => { if (paintIn(panel) !== name) swatches(panel).find((b) => b.title === name)?.click(); };
