import { readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ask } from '../src/net';
import { Progress, readPace, STEPS, tally, type Pace, type Step } from '../src/progress';
import { findCrowns, findingCrowns } from '../src/world/crowns';

const ALL = Object.keys(STEPS) as Step[], usual = (k: Step) => STEPS[k].each * STEPS[k].size;
/** Builds a made-up bend on a made-up clock: every step takes as long as `takes` says, and the counted ones tell how far they are. Gives what the screen showed every 20 ms. */
function build(takes: (k: Step) => number, pace: Pace = {}) {
  let t = 100; const p = new Progress(pace, () => t), end = new Map<Step, number>(), ends = (k: Step): number => { if (!end.has(k)) end.set(k, Math.max(0, ...STEPS[k].after.map(ends)) + takes(k)); return end.get(k)!; }, all = ends('sharp'), over = new Set<Step>(), seen: { passed: number; share: number; say: string; count: string }[] = [];
  const begun = new Set<Step>(), count = (k: Step, n: number) => { if (!begun.has(k)) { begun.add(k); p.tell(k, 0, STEPS[k].size); } p.tell(k, n, STEPS[k].size); };
  for (let q = 0; q < all; q += 0.02) { t = 100 + q; for (const k of ALL) { if (over.has(k)) continue; const e = ends(k), b = e - takes(k); if (q >= e) { over.add(k); p.tell(k); } else if (STEPS[k].count && q >= b) count(k, Math.floor(((q - b) / takes(k)) * STEPS[k].size)); } seen.push({ passed: q / all, share: p.share(), ...p.doing() }); }
  t = 100 + all; for (const k of ALL) p.tell(k); return { p, seen, off: seen.reduce((a, s) => a + Math.abs(s.passed - s.share), 0) / seen.length };
}

describe('how full the road is while a bend is built', () => {
  it('is the share of the wait that has passed, when all goes as expected', () => { const { seen } = build(usual); for (const s of seen) expect(Math.abs(s.share - s.passed)).toBeLessThan(0.05); });
  it('soon notices a line ten times slower than expected', () => { expect(build((k) => usual(k) * (/parts|photos/.test(k) ? 10 : 1)).off).toBeLessThan(0.12); });
  it('is nearly right the second time on a device four times slower', () => { const slow = (k: Step) => usual(k) * 4, first = build(slow), next = build((k) => slow(k) * (STEPS[k].kept ?? 1), first.p.learned()); expect(next.off).toBeLessThan(0.02); expect(next.off).toBeLessThan(first.off); });
  it('never goes back and is not full before the end', () => { let n = 0; for (const f of [1, 0.1, 8]) { const { seen, p } = build((k) => usual(k) * (n++ % 2 ? f : 1)); seen.forEach((s, i) => { expect(s.share).toBeLessThan(1); if (i) expect(s.share).toBeGreaterThanOrEqual(seen[i - 1].share); }); expect(p.share()).toBe(1); } });
  it('does not go back when there turns out to be more to do', () => { let t = 0; const p = new Progress({}, () => t); p.tell('terrain', 0, 10); t = 1; p.tell('terrain', 9, 10); const was = p.share(); p.tell('terrain', 9, 90); expect(p.share()).toBe(was); });
});
describe('what is said while a bend is built', () => {
  it('counts what people can count, and only that', () => { const { seen } = build(usual); for (const s of seen) { const k = ALL.find((q) => STEPS[q].say === s.say)!; if (!STEPS[k].count) expect(s.count).toBe(''); else if (s.count) expect(s.count).toMatch(new RegExp(`^\\d+ of ${STEPS[k].size}$`)); } expect(seen.some((s) => s.count)).toBe(true); });
  it('stays with a step until it is finished', () => { const { seen } = build((k) => usual(k) * (k === 'parts' ? 0.7 : 1)), told = seen.map((s) => s.say).filter((s, i, a) => s !== a[i - 1]); expect(new Set(told).size).toBe(told.length); });
  it('waits for the files of the app before the ground, however quick the map was', () => { let t = 0; const p = new Progress({}, () => t); for (const k of ['roads', 'terrain', 'fit', 'photos', 'width'] as Step[]) p.tell(k); t = 1; p.tell('parts', 12.7, 30); expect(p.doing()).toEqual({ say: STEPS.parts.say, count: '12 of 30' }); p.tell('parts'); expect(p.doing().say).toBe(STEPS.ground.say); });
  it('expects as many files as the app has', () => { const files = readdirSync(new URL('../public/scans', import.meta.url)).filter((f) => f.includes('.')), models = readdirSync(new URL('../public', import.meta.url)).filter((f) => f.endsWith('.glb')); expect(STEPS.parts.size).toBe(files.length + models.length); });
});
describe('the pace of a device', () => {
  it('moves halfway to what it was this time', () => { const { p } = build((k) => usual(k) * 3); expect(p.learned().land).toBeCloseTo(STEPS.land.each * 3, 1); expect(p.learned({ land: STEPS.land.each }).land).toBeCloseTo(STEPS.land.each * 2, 1); });
  it('does not expect shaders to be built again, unless they always are', () => { const cold = STEPS.shaders.each, first = build(usual).p.learned().shaders!; expect(first).toBeCloseTo(cold * STEPS.shaders.kept!, 3); expect(build(usual).p.learned({ shaders: first / 2 }).shaders).toBe(first / 2); expect(build((k) => usual(k) * (k === 'shaders' ? 0.3 : 1)).p.learned({ shaders: first }).shaders).toBeCloseTo((first + cold * 0.3) / 2, 3); });
  it('is not learned from files that were there already', () => { let t = 0; const p = new Progress({}, () => t); p.tell('parts', 30, 30); t = 0.01; p.tell('parts'); expect(p.learned()).toEqual({}); expect(p.learned({ parts: 0.2 })).toEqual({ parts: 0.2 }); });
  it('is read back, without what makes no sense', () => { expect(readPace('{"land":0.5,"ride":"x","trees":-1,"parts":1e9,"other":1}')).toEqual({ land: 0.5 }); for (const bad of [null, '', 'null', '[]', '{']) expect(readPace(bad)).toEqual({}); });
});
describe('counting while it goes on', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('adds up what loads side by side', () => { const told: [number, number][] = [], count = tally((d, n) => told.push([d, n])), a = count(), b = count(); a(0, 4); b(0, 6); a(3, 4); b(6, 6); expect(told).toEqual([[0, 4], [0, 10], [3, 10], [9, 10]]); });
  it('hears how much of a file has arrived, where the server says how long it is', async () => {
    const send = (head: Record<string, string>) => vi.stubGlobal('fetch', async () => new Response(new ReadableStream({ start(c) { for (const n of [2, 6, 2]) c.enqueue(new Uint8Array(n)); c.close(); } }), { headers: head })), hear = async () => { const got: number[] = []; await ask('/a', async () => 1, { got: (s) => got.push(s) }); return got; };
    send({ 'Content-Length': '10' }); expect(await hear()).toEqual([0.2, 0.8, 1]); send({}); expect(await hear()).toEqual([]); send({ 'Content-Length': '4', 'Content-Encoding': 'br' }); expect(await hear()).toEqual([]);
  });
  it('finds the same crowns in pieces as in one go', () => {
    const n = 400, g = { n, half: 100 }, h = new Float32Array(n * n), ok = new Uint8Array(n * n).fill(1); for (let j = 2; j < n - 2; j++) for (let i = 2; i < n - 2; i++) h[j * n + i] = 9 + 5 * Math.sin(i / 5) * Math.cos(j / 6) + 2 * Math.sin((i * j) / 900);
    const parts: number[] = [], work = findingCrowns(g, h, ok); for (;;) { const r = work.next(); if (r.done) { expect(r.value).toEqual(findCrowns(g, h, ok)); expect(r.value.length).toBeGreaterThan(50); break; } parts.push(r.value); }
    expect(parts.length).toBeGreaterThan(10); parts.forEach((v, i) => { expect(v).toBeGreaterThan(parts[i - 1] ?? 0); expect(v).toBeLessThanOrEqual(1); });
  });
});
