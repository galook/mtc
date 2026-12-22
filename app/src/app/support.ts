import type { View } from '../render/view';
import { detail } from '../quality';
import { h } from './dom';

/** The picture needs WebGPU or, failing that, WebGL 2. WebGPU can still turn out to have no usable graphics card behind it, which only shows once it starts. */
export function canDraw(): boolean {
  if ((navigator as { gpu?: unknown }).gpu) return true;
  try { const gl = document.createElement('canvas').getContext('webgl2'); gl?.getExtension('WEBGL_lose_context')?.loseContext(); return !!gl; } catch { return false; }
}

/** Which update helps, going by the device. */
function advice(ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1): string {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch)) return 'Update to the newest iOS in Settings, General, Software Update. Every browser on an iPhone or iPad uses the graphics that come with iOS, so another browser will not help.';
  if (/Android/.test(ua)) return 'Update Chrome and Android System WebView in the Play Store, then open this page in Chrome.';
  return 'Update your browser, or open this page in a current Chrome, Edge, Safari or Firefox. If it is already current, turn on hardware acceleration in its settings.';
}

function cover(title: string, why: string, what: string, button: string) {
  if (document.querySelector('.nogfx')) return;
  document.body.append(h('div', { class: 'nogfx', role: 'alert' }, h('div', {}, h('div', { class: 'brand' }, h('i', { class: 'post' }), 'Turn simulator'), h('h1', {}, title), h('p', {}, why), h('p', {}, what), h('button', { type: 'button', class: 'primary', onclick: () => location.reload() }, button))));
}
/** Covers the page with the reason nothing can be drawn and what to do about it. */
export const noGraphics = () => cover('This browser cannot draw the ride', 'The 3D picture needs WebGPU or WebGL 2, and this browser offers neither.', advice(), 'Try again');

const AGAIN = 'turn-sim.again', LATELY = 60e3;
/**
 * The device took the graphics away: after sleep, a driver update, or on a phone because another app needed them.
 * The renderer cannot start again on the same page, but the address holds the bend and the settings, so loading the page
 * again brings the ride back. When that has just been done and did not last, the user decides.
 */
export function revive() {
  if (document.hidden) { document.addEventListener('visibilitychange', revive, { once: true }); return; } // a phone would only take them away once more
  let last = Infinity; try { last = Date.now() - Number(sessionStorage.getItem(AGAIN) ?? 0); sessionStorage.setItem(AGAIN, String(Date.now())); } catch { last = 0; /* nothing can be kept, so it could go round in circles */ }
  if (last > LATELY) location.reload(); else cover('The picture stopped', 'This device took the graphics away from the page, which happens when it runs short of memory.', 'Your bend and settings are kept. Closing other tabs or apps helps, and so does the light picture detail in the settings.', 'Load it again');
}

/** Settings of the renderer that have to be in place before the first picture. */
export function lighten(view: View) { view.air.sun.shadow.mapSize.set(detail.shadow, detail.shadow); }
