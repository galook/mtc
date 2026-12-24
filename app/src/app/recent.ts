import { outline, same, type Bend } from './bend';
import { LISTED } from './pictures';
import type { Place } from '../world/place';
import type { Hint } from '../world/turns';

/** A bend that was ridden. The picture is from the ride itself, for bends the app has none of. */
export interface Ridden extends Bend { shot?: string }
const KEY = 'turn-sim.ridden', KEEP = 12, W = 480, H = 270;

/** The built-in bend that an entry stands for, if it is one. */
export const listed = (b: Bend) => LISTED.find((l) => same(l, b));
/** The bends ridden last, newest first, kept in this browser. */
class Recent {
  list: Ridden[] = []; private now: Ridden | null = null; private apex: [number, number] = [0, 0];
  constructor() { try { const l = JSON.parse(localStorage.getItem(KEY) ?? '[]'); if (Array.isArray(l)) this.list = l.filter((b) => Array.isArray(b?.line) && Number.isFinite(b.lat) && Number.isFinite(b.lon) && b.line[b.to * 2 + 1] !== undefined); } catch { /* nothing kept, or not allowed to look */ } }
  add(p: Place, lat: number, lon: number, hint?: Hint) {
    const seen: Ridden = { lat, lon, hint, name: p.name, surface: p.surface, ...outline(p.road, p.cornerAt) }, known = listed(seen), old = this.list.find((b) => same(b, seen));
    seen.shot = old?.shot; this.list = [seen, ...this.list.filter((b) => b !== old)].slice(0, KEEP); this.save();
    this.now = known || seen.shot ? null : seen; this.apex = [p.road.x[p.cornerAt], p.road.y[p.cornerAt]];
  }
  /** Called after every drawn frame with where the bike is: keeps a picture when it first reaches the middle of the bend. */
  pass(canvas: HTMLCanvasElement, at: { x: number; y: number }) {
    const b = this.now; if (!b || Math.hypot(at.x - this.apex[0], at.y - this.apex[1]) > 5) return; this.now = null; void this.keep(canvas, b).catch(() => { /* then the bend has no picture */ });
  }
  /** Reading the picture back at once would hold the ride up, so the browser takes a copy and works on it meanwhile. */
  private async keep(canvas: HTMLCanvasElement, b: Ridden) {
    const from = await createImageBitmap(canvas), k = Math.max(W / from.width, H / from.height), w = from.width * k, h = from.height * k, o = document.createElement('canvas'); o.width = W; o.height = H;
    const g = o.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(from, (W - w) / 2, (H - h) / 2, w, h); from.close(); const jpeg = await new Promise<Blob | null>((r) => o.toBlob(r, 'image/jpeg', 0.75)); if (!jpeg) return;
    const read = new FileReader(); await new Promise((r) => { read.onloadend = r; read.readAsDataURL(jpeg); }); if (typeof read.result === 'string') { b.shot = read.result; this.save(); }
  }
  clear() { this.list = []; this.now = null; this.save(); }
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.list)); } catch { /* full or not allowed: the list still works until the page closes */ } }
}
export const recent = new Recent();
