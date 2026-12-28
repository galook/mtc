/** How hard to try. `silence`: after this long without a single byte the connection counts as dead [ms]. `within`: no new try after this [ms]. */
export interface Patience { tries: number; silence: number; pause: number; within: number; /** Hears how much of it has arrived, from 0 to 1. Only where the server says how long it is */ got?: (share: number) => void }
const USUAL: Patience = { tries: 6, silence: 8000, pause: 500, within: 20000 }, NOTHING = new Set([204, 404, 410]), WAIT = new Set([408, 425, 429]);
/** When the last byte of anything arrived. On a slow line one request may have to wait for the others, which does not mean that it is lost. */
let heard = 0;

/**
 * Fetches something the ride needs, over lines that drop out and from servers that are busy for a moment or just being
 * replaced. Null when the server says there is nothing at that address. `read` may throw when what arrived is damaged,
 * which counts as a failed try. Throws when it is no use.
 */
export async function ask<T>(url: string, read: (b: Blob) => Promise<T>, o: Partial<Patience> = {}): Promise<T | null> {
  const p = { ...USUAL, ...o }, began = Date.now();
  for (let n = 1; ; n++) {
    const stop = new AbortController(); let mine = Date.now(), again = n < p.tries, wait = p.pause * 2 ** (n - 1) * (0.75 + 0.5 * Math.random()), why: unknown;
    const watch = setInterval(() => { const quiet = Date.now() - mine; if (quiet > p.silence && (Date.now() - heard > 2000 || quiet > p.silence * 4)) stop.abort(new Error('no answer')); }, 500);
    try {
      // a browser keeps some failed answers too, so from the second try on it has to ask the server
      const r = await fetch(url, { signal: stop.signal, cache: n > 1 ? 'reload' : 'default' }); mine = heard = Date.now();
      if (NOTHING.has(r.status)) { void r.body?.cancel(); return null; }
      if (r.ok) { const bits: BlobPart[] = [], long = r.headers.has('content-encoding') ? 0 : Number(r.headers.get('content-length')) || 0; let n = 0; if (r.body) for (const from = r.body.getReader(); ; ) { const { done, value } = await from.read(); if (done) break; mine = heard = Date.now(); bits.push(value); n += value.length; if (long) p.got?.(Math.min(1, n / long)); } return await read(new Blob(bits, { type: r.headers.get('content-type') ?? '' })); }
      void r.body?.cancel(); why = `answer ${r.status}`; if (r.status < 500 && !WAIT.has(r.status)) again = false; wait = Math.max(wait, Math.min(15, Number(r.headers.get('retry-after')) || 0) * 1000);
    } catch (e) { why = e; } finally { clearInterval(watch); }
    if (!again || Date.now() - began + wait > p.within) throw new Error(`${url} did not load`, { cause: why }); await new Promise((f) => setTimeout(f, wait));
  }
}

/** Does something once and keeps the result. A failure is not kept, so whoever needs it next tries again. */
export function once<T>(work: () => Promise<T>): () => Promise<T> { let p: Promise<T> | null = null; return () => (p ??= work().catch((e) => { p = null; throw e; })); }
