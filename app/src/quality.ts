/**
 * How much picture this device is asked to carry. Phones and tablets get the light set: a phone browser
 * closes a page that takes several hundred megabytes of textures. It changes only what is drawn, never
 * the shape of the road, so a ride is the same on every device.
 */
export type Detail = 'auto' | 'light' | 'full';
const STORE = 'turn-sim.detail';
const page = typeof window !== 'undefined' && typeof matchMedia === 'function';

/** What the user asked for: `?detail=light` or `?detail=full` in the address, or the choice kept on this device. */
export function asked(): Detail {
  if (!page) return 'auto'; let v = new URLSearchParams(location.search).get('detail');
  try { v ??= localStorage.getItem(STORE); } catch { /* private window */ }
  return v === 'light' || v === 'full' ? v : 'auto';
}
/** Keeps the choice. The textures are loaded once, so it takes effect when the page loads again. */
export function ask(d: Detail) { try { if (d === 'auto') localStorage.removeItem(STORE); else localStorage.setItem(STORE, d); } catch { /* not kept, then */ } }

/** A finger is the main pointer, or the browser reports little memory. */
const small = () => page && (matchMedia('(pointer: coarse) and (hover: none)').matches || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4);
const light = asked() === 'light' || (asked() === 'auto' && small());

export const detail = {
  light,
  /** Folder inside public/scans to load from. tools/textures/small.py makes the half-size copies. */ scans: light ? 'small/' : '',
  /** Size of scans and of the pictures taken of trees, as a share of the full size */ scale: light ? 0.5 : 1,
  /** Longest side of an aerial photo on the graphics card [px] */ photo: light ? 2048 : 4096,
  /** Longest side of each shadow map [px] */ shadow: light ? 1024 : 2048,
  /** Trees on the slopes further out: how far they go [m], most of them on a hectare, and how much wider each is drawn to make up for missing ones */ woods: light ? { reach: 900, most: 180, wide: 1.5 } : { reach: 1500, most: 550, wide: 1 },
  /** Share of the grass tufts beside the road */ grass: light ? 0.5 : 1,
};
