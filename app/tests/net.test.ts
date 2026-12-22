import { afterEach, describe, expect, it, vi } from 'vitest';
import { ask, once } from '../src/net';

afterEach(() => vi.unstubAllGlobals());
const quick = { pause: 5, silence: 60, within: 3000 }, text = (b: Blob) => b.text();
/** A made-up server: the answers in turn, the last one again and again. Remembers how it was asked. */
function server(...answers: (() => Response | Promise<Response>)[]) { const how: RequestInit[] = []; vi.stubGlobal('fetch', async (_u: string, o: RequestInit) => { how.push(o); return answers[Math.min(how.length, answers.length) - 1](); }); return how; }
const fine = () => new Response('fine'), broken = () => { throw new TypeError('Failed to fetch'); };
/** Sends `bits`, one every `ms`, and then goes silent or ends. */
const line = (bits: string[], ms: number, ends: boolean, o: () => AbortSignal) => new Response(new ReadableStream({ async start(c) { o().addEventListener('abort', () => { try { c.error(o().reason); } catch { /* over */ } }); for (const b of bits) { await new Promise((r) => setTimeout(r, ms)); try { c.enqueue(new TextEncoder().encode(b)); } catch { return; } } if (ends) c.close(); } }));

describe('asking for something over a bad line', () => {
  it('tries again after a dropped connection and a busy server', async () => { const how = server(broken, () => new Response('', { status: 503 }), fine); expect(await ask('/a', text, quick)).toBe('fine'); expect(how).toHaveLength(3); });
  it('goes past what the browser has kept from the second try on', async () => { const how = server(() => new Response('', { status: 503 }), fine); await ask('/a', text, quick); expect(how.map((o) => o.cache)).toEqual(['default', 'reload']); });
  it('takes no for an answer where there is nothing', async () => { for (const s of [404, 410, 204]) { const how = server(() => new Response(null, { status: s })); expect(await ask('/a', text, quick), `${s}`).toBeNull(); expect(how).toHaveLength(1); } });
  it('does not insist when the question itself is wrong', async () => { const how = server(() => new Response('', { status: 400 })); await expect(ask('/a', text, quick)).rejects.toThrow('did not load'); expect(how).toHaveLength(1); });
  it('gives up in the end', async () => { const how = server(broken); await expect(ask('/a', text, { ...quick, tries: 4 })).rejects.toThrow('did not load'); expect(how).toHaveLength(4); const t = Date.now(); await expect(ask('/a', text, { tries: 50, pause: 20, within: 100 })).rejects.toThrow(); expect(Date.now() - t).toBeLessThan(400); });
  it('waits as long as the server says', async () => { server(() => new Response('', { status: 429, headers: { 'Retry-After': '1' } }), fine); const t = Date.now(); expect(await ask('/a', text, quick)).toBe('fine'); expect(Date.now() - t).toBeGreaterThan(950); });
  it('asks again when what arrived is damaged', async () => { const how = server(() => new Response('br'), fine); expect(await ask('/a', async (b) => { const t = await b.text(); if (t !== 'fine') throw new Error('damaged'); return t; }, quick)).toBe('fine'); expect(how).toHaveLength(2); });
  it('leaves a silent connection, before the answer or in the middle of it', async () => {
    const o = { ...quick, silence: 300 }, how: RequestInit[] = []; const now = () => how.at(-1)!.signal!;
    for (const dead of [() => new Promise<Response>((_, no) => now().addEventListener('abort', () => no(now().reason))), () => line(['fi'], 5, false, now)]) { how.length = 0; vi.stubGlobal('fetch', async (_u: string, q: RequestInit) => { how.push(q); return how.length === 1 ? dead() : fine(); }); expect(await ask('/a', text, o)).toBe('fine'); expect(how).toHaveLength(2); }
  }, 15000);
  it('has patience with a slow one', async () => { const how: RequestInit[] = []; vi.stubGlobal('fetch', async (_u: string, q: RequestInit) => { how.push(q); return line([...'slowly but surely'], 90, true, () => q.signal!); }); expect(await ask('/a', text, { ...quick, silence: 400 })).toBe('slowly but surely'); expect(how).toHaveLength(1); });
});
describe('doing something once', () => {
  it('keeps what worked and forgets what did not', async () => { let n = 0; const f = once(async () => { if (++n === 1) throw new Error('no'); return n; }); await expect(f()).rejects.toThrow('no'); expect(await f()).toBe(2); expect(await f()).toBe(2); });
  it('is not done twice at the same time', async () => { let n = 0; const f = once(async () => { await new Promise((r) => setTimeout(r, 5)); return ++n; }); expect(await Promise.all([f(), f()])).toEqual([1, 1]); });
});
