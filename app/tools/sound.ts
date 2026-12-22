// bun tools/sound.ts [folder]: write the sound of a few typical rides as WAV files, with how loud they are and what they cost.
import { mkdirSync, writeFileSync } from 'node:fs';
import { WEATHER } from '../tests/weather'; import { camera, render, ride, script, SR, wav, type Act, type View } from '../tests/listen';
const dir = process.argv[2] ?? 'sounds', only = process.argv[3]; mkdirSync(dir, { recursive: true }); const dB = (x: number) => (20 * Math.log10(Math.max(1e-9, x))).toFixed(1);
const RIDES: [string, () => ReturnType<typeof ride>, View, ((end: number, crash: number) => Act[])?][] = [
  ['dry-behind', () => ride(12), 'chase'], ['dry-helmet', () => ride(12), 'rider'], ['dry-roadside', () => ride(0), 'roadside'], ['cobbles-behind', () => ride(6), 'chase'],
  ['rain-helmet', () => ride(12, WEATHER.rain), 'rider'], ['rain-roadside', () => ride(0, WEATHER.rain), 'roadside'], ['storm-behind', () => ride(0, WEATHER.storm), 'chase'],
  ['crash-behind', () => ride(0, { cornerSpeed: 95, maxLean: 60 }), 'chase'], ['crash-roadside', () => ride(0, { cornerSpeed: 95, maxLean: 60 }), 'roadside'], ['crash-rain-behind', () => ride(0, { ...WEATHER.rain, cornerSpeed: 80, maxLean: 60 }), 'chase'],
  ['crash-quarter-speed', () => ride(0, { cornerSpeed: 95, maxLean: 60 }), 'chase', (_e, c) => [{ at: 0, do: 'play', t: c - 1.2, rate: 0.25 }]],
];
for (const [name, make, view, plan] of RIDES) {
  if (only && !name.includes(only)) continue; const s = make(), end = s.samples.at(-1)!.t, acts = plan?.(end, s.crashAt), length = acts ? (end - acts[0].t!) / (acts[0].rate ?? 1) + 0.8 : end + 0.8, { told } = script(s, camera(s, view), length, acts), at = performance.now(), { L, R } = render(told, length), cost = performance.now() - at;
  let peak = 0, sum = 0; for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); sum += (L[i] ** 2 + R[i] ** 2) / 2; } writeFileSync(`${dir}/${name}.wav`, wav(L, R));
  console.log(`${name.padEnd(20)} ${s.outcome.padEnd(30)} ${(L.length / SR).toFixed(1)} s  level ${dB(Math.sqrt(sum / L.length))} dB  peak ${dB(peak)} dB  ${((cost / 1000 / (L.length / SR)) * 100).toFixed(1)}% of one core`);
}
