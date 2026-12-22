import type { Frame } from './geo';

/** Survey of what stands around the bend; see server/canopy.ts for the sources. Rows run from north to south. */
export interface Canopy { credit: string; source: string; half: number; n: number; /** Metres above ground, buildings included */ h: Float32Array; /** How green each spot is in an infrared photo, -1 to 1; null where there is no such photo */ green: Float32Array | null }

export function parseCanopy(b: Uint8Array, half: number): Canopy | null {
  const cut = b.indexOf(10); if (cut < 0) return null; const m = JSON.parse(new TextDecoder().decode(b.subarray(0, cut))) as { source: string; credit: string; unit: number; n: number; green?: boolean }, n = m.n, d = b.subarray(cut + 1); if (d.length !== n * n * (m.green ? 3 : 2)) return null; const hi = d.slice(0, n * n * 2); /* the slice starts on an even byte, which 16-bit numbers need */
  return { credit: m.credit, source: m.source, half, n, h: Float32Array.from(new Uint16Array(hi.buffer), (v) => v * m.unit), green: m.green ? Float32Array.from(d.subarray(n * n * 2), (v) => v / 127.5 - 1) : null };
}
/** Part of the address, because browsers keep a reply for a week: raise it whenever the reply changes, like the key in server/canopy.ts. */
const FORMAT = 4;
/** `cell` is the size of one spot in metres. */
export async function loadCanopy(f: Frame, half: number, patience = 20000, cell = 0.5): Promise<Canopy | null> {
  try { const n = Math.round((2 * half) / cell), r = await fetch(`/canopy?v=${FORMAT}&lat=${f.lat.toFixed(6)}&lon=${f.lon.toFixed(6)}&half=${half}&n=${n}`, { signal: AbortSignal.timeout(patience) }); return r.ok ? parseCanopy(new Uint8Array(await r.arrayBuffer()), half) : null; } catch { return null; }
}
