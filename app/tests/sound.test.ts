import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Scene } from '../src/audio/scene';
import { KINDS } from '../src/audio/hits';
import { unpack } from '../src/audio/real';
import { HEAD, P } from '../src/audio/synth';
import type { Simulation } from '../src/sim';
import { bend, camera, clicks, db, drive, FALL, follow, level, note, only, pass, peak, play, post, REAL, render, ride, script, SR, steady, thin, tuned, unridden, WETFALL, type Act, type View } from './listen';
import { WEATHER } from './weather';

describe('the engine', () => {
  it('plays the note of its revs', () => {
    const s = ride(12), { told, L } = play(s, 'chase', 18), dry = thin(render(only(told, [P.exhaust]), 18).L), at = steady(s).filter((q) => q.t < 17), off = at.map((q) => tuned(dry, q.t, q.rpm / 60)); console.log('revs', at.map((q) => q.rpm.toFixed(0)).join(' '), '\nheard', off.map((q) => q.toFixed(3)).join(' '));
    expect(at.length).toBeGreaterThan(5); for (const q of off) expect(Math.abs(q - 1)).toBeLessThan(0.012); expect(Math.abs(tuned(thin(L), at[0].t, at[0].rpm / 60) - 1)).toBeLessThan(0.012); // and still does with everything else around it
  });
  it('beats unevenly, once every second turn', () => { const s = ride(12), { told } = play(s, 'chase', 6), x = thin(render(only(told, [P.exhaust]), 6).L), q = steady(s)[2], f = q.rpm / 60, odd = db((note(x, q.t, f * 0.5, 0.4, 1) + note(x, q.t, f * 1.5, 0.4, 1)) / (note(x, q.t, f, 0.4, 1) + note(x, q.t, f * 2, 0.4, 1))); console.log('uneven beat', odd.toFixed(1), 'dB'); expect(odd).toBeGreaterThan(-26); expect(odd).toBeLessThan(-4); });
  it('has a voice above its note, as recordings of the real one do', () => {
    // an R 1150 RT between 2600 and 5400 rpm has overtones 4 to 8 on average 5 dB below its strongest tone; without the voice of pipes and engine they were 24 dB below
    const under = [2900, 3400, 3900, 4400].map((rpm) => { const take = drive(2, () => ({ v: 0, rpm, thr: 0.1, gear: 1 })), x = thin(render(script(take, follow(take, 'chase'), 2).told, 2).L), v = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => db([0.5, 0.8, 1.1, 1.4, 1.7].reduce((e, t) => e + note(x, t, (rpm / 60) * k, 0.3, 1), 0))); return Math.max(...v) - v.slice(3).reduce((a, b) => a + b) / 5; }); console.log('overtones 4 to 8 below the strongest', under.map((q) => q.toFixed(1)).join(' '), 'dB'); expect(under.reduce((a, b) => a + b) / 4).toBeLessThan(12);
  });
  it('goes from one recorded turn to the next without a click, whatever the revs do', () => {
    const plans = { idle: () => 1150, climb: (t: number) => 1200 + 2300 * t, drop: (t: number) => 7500 - 2000 * t, blips: (t: number) => 2500 + 1200 * Math.sin(9 * t) };
    for (const [name, rpm] of Object.entries(plans)) { const take = drive(3, (t) => ({ v: 0, rpm: rpm(t), thr: 0.2, gear: 1 })), x = render(only(script(take, follow(take, 'chase'), 3).told, [P.mech]), 3).L, worst: number[] = []; for (let t = 0.5; t < 2.9; t += 0.05) worst.push(bend(x, t, t + 0.05)); worst.sort((a, b) => a - b); const far = worst.at(-1)! / worst[worst.length >> 1]; console.log(name, 'sharpest place against an ordinary one', far.toFixed(1)); expect(level(x, 0.5, 2.9)).toBeGreaterThan(-60); expect(far).toBeLessThan(5); }
  });
  it('is still heard when the recordings did not arrive', () => { const s = ride(12), told = play(s, 'chase', 2).told; expect(level(render(told, 2, SR, null).L, 0.5, 1.9)).toBeGreaterThan(-36); expect(level(render(only(told, [P.exhaust]), 2, SR, null).L, 0.5, 1.9)).toBeGreaterThan(-45); });
  it('turns over at half and a quarter of its speed in slow motion', () => { const s = ride(12), q = steady(s)[3]; for (const rate of [0.5, 0.25]) { const { told } = play(s, 'chase', 3, [{ at: 0, do: 'play', t: q.t - 1.2 * rate, rate }]), x = thin(render(only(told, [P.exhaust]), 3).L); expect(Math.abs(tuned(x, 1.2, (q.rpm / 60) * rate, 0.12, 0.6) - 1)).toBeLessThan(0.015); } });
  it('stops after a fall', () => { const s = ride(0, FALL), { told } = play(s, 'chase', 10); const x = render(only(told, [P.exhaust, P.intake, P.mech]), 10).L; expect(level(x, s.crashAt + 1.7, s.crashAt + 2.5)).toBeLessThan(-75); });
});

describe('the recordings', () => {
  it('unpack to whole pieces and clean turns', () => { const e = REAL.pieces.filter((p) => p.kind === 'engine'); expect(e.length).toBe(3); for (const p of e) for (let i = 1; i < p.turns.length; i++) { const rpm = (60 * REAL.rate) / (p.turns[i] - p.turns[i - 1]); expect(rpm).toBeGreaterThan(900); expect(rpm).toBeLessThan(5000); expect(p.turns[i]).toBeLessThan(p.sound.length); } for (const p of REAL.pieces) { expect(peak(p.sound)).toBeGreaterThan(0.2); expect(peak(p.sound)).toBeLessThanOrEqual(1); } });
  it('are refused when the file is cut short', () => { const f = readFileSync(new URL('../src/audio/real.bin', import.meta.url)); expect(() => unpack(new Uint8Array(f.subarray(0, 300000)).buffer)).toThrow(); });
});

describe('where you listen from', () => {
  it('shifts the note as the bike passes, up on the way in and down on the way out', () => {
    const v = 22, rpm = 4200, len = 6, { told } = script(pass(v, rpm, len), post(0, -5), len), x = thin(render(only(told, [P.exhaust]), len).L), heard: string[] = [];
    for (const t of [0.6, 1.2, 1.8, 4.2, 4.8, 5.4]) { const e = (t - len / 2) * v, vr = (v * e) / Math.hypot(e, 5), want = 343 / (343 + vr), got = tuned(x, t, rpm / 60); heard.push(`${vr.toFixed(0)} m/s ${want.toFixed(3)}/${got.toFixed(3)}`); expect(Math.abs(got / want - 1)).toBeLessThan(0.005); } console.log('expected/heard', heard.join(', '));
  });
  it('is loudest when the bike is nearest, and moves across the picture', () => {
    const { L, R } = render(script(pass(22, 4200, 6), post(0, -5), 6).told, 6), side = (t: number) => level(L, t, t + 0.3) - level(R, t, t + 0.3); expect(level(L, 2.7, 3.3)).toBeGreaterThan(level(L, 0.2, 0.8) + 8); console.log('left against right', [1, 2.5, 3.2, 4.5].map((t) => side(t).toFixed(1)).join(' '), 'dB'); expect(side(2)).toBeGreaterThan(5); expect(side(4)).toBeLessThan(-5);
  });
  it('dies away as the bike leaves', () => { const { L, R } = render(script(pass(25, 3900, 9, 0.3), post(0, -5), 9).told, 9), at = (t: number) => Math.max(level(L, t, t + 0.25), level(R, t, t + 0.25)), top = Math.max(at(4), at(4.25), at(4.5)); console.log('after the pass', [5, 6, 7, 8.5].map((t) => (at(t) - top).toFixed(0)).join(' '), 'dB'); expect(at(8.5)).toBeLessThan(top - 20); });
  it('has more wind in the helmet than behind the bike, and more of it at speed', () => {
    const w = (v: number, back: number) => { const take = pass(v, 3500, 1.5), e = (t: number) => post((t - 0.75) * v - back, 0)(t); return level(render(only(script(take, e, 1.4).told, [P.wind]), 1.4).L, 0.5, 1.3); }, fast = w(25, 0), slow = w(12.5, 0), behind = w(25, 5); console.log('wind at 90 km/h', fast.toFixed(0), 'at 45', slow.toFixed(0), 'behind the bike', behind.toFixed(0)); expect(fast).toBeGreaterThan(behind + 8); expect(fast - slow).toBeGreaterThan(10); expect(fast - slow).toBeLessThan(18);
  });
});

describe('tyres and falls', () => {
  it('lets a slide be heard before the fall, and stays quiet on a clean ride', () => {
    const T = [P.scrub, P.squeal, P.loose], rest = [P.exhaust, P.intake, P.mech, P.roll, P.rumble, P.hiss, P.wind, P.trees, P.rain, P.taps];
    for (const [name, i, o] of [['dry', 0, FALL], ['dry 2', 12, FALL], ['wet', 0, WETFALL]] as const) for (const view of ['chase', 'rider'] as const) {
      const s = ride(i, o), c = s.crashAt, { told } = script(s, camera(s, view), 3.2, [{ at: 0, do: 'play', t: c - 2.7 }]), a = render(only(told, T), 3.2).L, b = render(only(told, rest), 3.2).L, diff = (t: number) => level(a, t, t + 0.05) - level(b, t, t + 0.05); let from = 2.7; while (from > 0.1 && diff(from - 0.05) > -7) from -= 0.05; let top = -99; for (let t = 2.4; t < 2.7; t += 0.05) top = Math.max(top, diff(t));
      console.log(`${name} ${view}: ${s.outcome}, heard ${(2.7 - from).toFixed(2)} s before, up to ${top.toFixed(0)} dB against everything else`); expect(top).toBeGreaterThan(0); expect(2.7 - from).toBeGreaterThan(0.12);
    }
    for (const i of [12]) { const s = ride(i), { told } = script(s, camera(s, 'chase'), 14), a = render(only(told, T), 14).L, b = render(only(told, rest), 14).L; let loud = 0; for (let t = 0.2; t < 13.9; t += 0.1) if (level(a, t, t + 0.1) - level(b, t, t + 0.1) > 0) loud++; console.log('clean ride: scrub louder than the rest for', (loud / 10).toFixed(1), 's'); expect(loud).toBeLessThan(5); }
  });
  it('knocks when the recording says so', () => {
    const s = ride(0, FALL), c = s.crashAt, { told } = script(s, camera(s, 'chase'), 4, [{ at: 0, do: 'play', t: c - 0.5 }]), x = render(only(told, [], true), 4).L; const big = s.wreck!.bursts.filter((b) => b.power > 0.3 && b.t < c + 3); expect(big.length).toBeGreaterThan(1);
    for (const b of big) { const t = b.t - c + 0.5; expect(level(x, t, t + 0.05)).toBeGreaterThan(-26); }
  });
  it('knocks hard and short, not like a bell', () => { // real blows lose 10 dB within 2 to 16 ms
    const n = KINDS.indexOf('metal'), told = script(pass(0, 0, 1), post(0, -5), 1).told.map((q, k) => { const say = new Float32Array(HEAD + (k === 30 ? 3 : 0)); say.set(q.say.subarray(0, HEAD)); if (k === 30) say.set([n, 0.6, 0], HEAD); return { at: q.at, say }; }), x = render(only(told, [], true), 1).L, loud = Array.from({ length: 200 }, (_, k) => level(x, 0.49 + k / 1000, 0.492 + k / 1000)), top = loud.indexOf(Math.max(...loud)), gone = loud.findIndex((q, k) => k > top && q < loud[top] - 10) - top; console.log('a blow loses 10 dB in', gone, 'ms'); expect(gone).toBeGreaterThan(0); expect(gone).toBeLessThan(25);
  });
  it('scrapes louder the harder a part is pressed down', () => { const s = ride(0, FALL), a = script(s, camera(s, 'chase'), 0.5, [{ at: 0, do: 'play', t: 1 }]).told, at = (e: number) => { const t = a.map((q) => { const say = q.say.slice(); say[1 + P.drag + 2] = e; say[1 + P.drag + 3] = 12; return { at: q.at, say }; }); return level(render(only(t, [P.drag + 2]), 0.5).L, 0.1, 0.5); }; expect(at(0.5)).toBeGreaterThan(at(0.1) + 12); });
});

describe('behaving', () => {
  const all = (): [string, Simulation, View][] => [['dry', ride(12), 'chase'], ['rain', ride(12, WEATHER.rain), 'rider'], ['fall', ride(0, FALL), 'chase'], ['wet fall', ride(0, WETFALL), 'roadside']];
  it('never clips and is neither faint nor too loud', () => { for (const [name, s, v] of all()) { const len = Math.min(11, s.samples.at(-1)!.t), { L, R } = play(s, v, len), p = Math.max(peak(L), peak(R)), l = level(L, 0.5, len); console.log(name, v, 'level', l.toFixed(1), 'peak', db(p).toFixed(1)); expect(p).toBeLessThan(0.96); expect(l).toBeGreaterThan(-36); expect(l).toBeLessThan(-11); } });
  const T = 4, acts: Record<string, Act[]> = { pause: [{ at: 1, do: 'pause' }], 'pause and go on': [{ at: 1, do: 'pause' }, { at: 1.5, do: 'play' }], 'jump ahead': [{ at: 1, do: 'play', t: 9 }], 'jump back': [{ at: 1, do: 'play', t: 1 }], 'start again': [{ at: 1, do: 'play', t: 0 }], 'quarter speed': [{ at: 1, do: 'play', rate: 0.25 }], 'page stops drawing': [{ at: 1, do: 'stall' }], 'page draws again': [{ at: 1, do: 'stall' }, { at: 1.8, do: 'go' }], 'pause at once after a jump': [{ at: 1, do: 'play', t: 6 }, { at: 1.02, do: 'pause' }], 'jump while silent': [{ at: 1, do: 'pause' }, { at: 1.5, do: 'pause', t: 7 }, { at: 1.6, do: 'pause', t: 7.4 }, { at: 1.7, do: 'pause', t: 6.8 }] };
  it('does not click when it is paused, moved, slowed down or left alone', () => {
    const s = ride(12), worst: string[] = []; for (const [name, a] of Object.entries(acts)) { const { L } = play(s, 'chase', 3.2, [{ at: 0, do: 'play', t: T }, ...a]); for (const q of a) { const k = Math.max(clicks(L, q.at), q.do === 'stall' ? clicks(L, q.at + 0.25) : 0); worst.push(`${name} ${k.toFixed(2)}`); expect(k, name).toBeLessThan(1.35); } }
    const { L } = play(s, 'chase', 3.2, [{ at: 0, do: 'play', t: T }]), hard = L.slice(); hard.fill(0, Math.round(1.001 * SR)); console.log('clicks (1 = like the sound around it):', worst.join(', '), '| cut off with scissors', clicks(hard, 1).toFixed(2)); expect(clicks(hard, 1)).toBeGreaterThan(1.5); // the measure does catch a click
  });
  it('leaves nothing sounding after a pause, at the end, or when the page is hidden', () => { const s = ride(12), end = s.samples.at(-1)!.t; for (const a of [acts.pause, acts['page stops drawing'], acts['pause at once after a jump']]) expect(peak(play(s, 'chase', 3, [{ at: 0, do: 'play', t: T }, ...a]).L, 1.6)).toBe(0); expect(peak(play(s, 'chase', 3, [{ at: 0, do: 'play', t: end - 1 }]).L, 2)).toBe(0); });
  it('comes back no louder than it was', () => { const s = ride(12), plain = play(s, 'chase', 18).L; for (const [name, a] of Object.entries(acts)) { const { L } = play(s, 'chase', 3.2, [{ at: 0, do: 'play', t: T }, ...a]), max = (x: Float32Array) => { let m = -99; for (let t = 0; t < x.length / SR; t += 0.05) m = Math.max(m, level(x, t, t + 0.1)); return m; }; expect(max(L), name).toBeLessThan(max(plain) + 1); } });
  it('does not make up for knocks it missed while the sound was held up', () => { const s = ride(0, FALL), { told } = script(s, camera(s, 'chase'), 4, [{ at: 0, do: 'play', t: s.crashAt - 0.5 }]), held = told.map((q) => ({ at: q.at < 0.4 ? q.at : Math.max(q.at, 3), say: q.say })), late = render(held, 3.6).L, plain = render(told, 4).L; expect(db(peak(late, 2.9))).toBeLessThan(db(peak(plain)) + 0.5); expect(level(late, 3, 3.1)).toBeLessThan(level(plain, 3, 3.1) + 3); });
  it('sounds the same ridden live as replayed', () => {
    const s = unridden(0, FALL), live = new Scene(), at: number[] = [], heard: { out: Float32Array; hits: number[] }[] = [], hear = (q: Scene, t: number) => { q.hear({ take: s, t, rate: 1, playing: true, ear: post(0, 0)(t) }, 1 / 60); return { out: q.out.slice(), hits: q.hits.slice() }; };
    while (s.time < 45 && !(s.down && s.time > s.crashAt + 4)) { s.advance(1 / 60); const t = Math.max(0, s.time - 1 / 60); at.push(t); heard.push(hear(live, t)); } const again = new Scene(); let far = 0, knocks = 0, missed = 0; at.forEach((t, k) => { const q = hear(again, t); if (k > 2) q.out.forEach((v, j) => (far = Math.max(far, Math.abs(v - heard[k].out[j]) / (1 + Math.abs(v))))); knocks += q.hits.length / 3; missed += Math.abs(q.hits.length - heard[k].hits.length) / 3; });
    console.log('live against replay: largest difference', far.toExponential(1), 'knocks', knocks, 'missed', missed); expect(far).toBeLessThan(1e-3); expect(knocks).toBeGreaterThan(5); expect(missed).toBeLessThanOrEqual(knocks * 0.05);
  });
  it('sounds the same at a moment whether it was played or jumped to', () => { const s = ride(12), a = play(s, 'chase', 3, [{ at: 0, do: 'play', t: 2 }]).L, b = play(s, 'chase', 1, [{ at: 0, do: 'play', t: 4 }]).L; expect(Math.abs(level(a, 2.2, 2.9) - level(b, 0.2, 0.9))).toBeLessThan(1); });
  it('can be heard while the slider is dragged', () => { const s = ride(12), drag: Act[] = Array.from({ length: 60 }, (_, k) => ({ at: 0.5 + k / 60, do: 'pause', t: 3 + k * 0.03 })), { L } = play(s, 'chase', 2.5, [{ at: 0, do: 'pause', t: 3 }, ...drag]); expect(level(L, 0.8, 1.4)).toBeGreaterThan(-30); expect(peak(L, 1.95)).toBe(0); expect(peak(L, 0.3, 0.49)).toBe(0); });
  it('follows the volume and the mute button', () => { const s = ride(12), a = play(s, 'chase', 1.5, undefined, 1).L, b = play(s, 'chase', 1.5, undefined, 0.25).L; expect(level(a, 0.5, 1.4) - level(b, 0.5, 1.4)).toBeCloseTo(12, 0); expect(peak(play(s, 'chase', 1.5, undefined, 0).L)).toBe(0); });
  it('leaves most of the machine to the picture', () => { const s = ride(0, WETFALL), { told } = script(s, camera(s, 'chase'), 5, [{ at: 0, do: 'play', t: s.crashAt - 1 }]); render(told, 5); const at = performance.now(); render(told, 5); const cost = (performance.now() - at) / 5000; console.log('synthesiser', (cost * 100).toFixed(1), '% of one core'); expect(cost).toBeLessThan(0.3); });
});
