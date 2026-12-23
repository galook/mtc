// bun tools/sound.ts [folder] [part of a name]: write the sound of typical moments of a ride as WAV files, with how loud they are and what they cost.
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Take } from '../src/audio/scene';
import type { Simulation } from '../src/sim';
import { camera, drive, FALL, follow, pass, post, pull, render, ride, script, SR, wav, WETFALL, type Act, type View } from '../tests/listen';
import { WEATHER } from '../tests/weather';
const dir = process.argv[2] ?? 'sounds', only = process.argv[3]; mkdirSync(dir, { recursive: true }); const dB = (x: number) => (20 * Math.log10(Math.max(1e-9, x))).toFixed(1);
interface Moment { take: Take; ear: Parameters<typeof script>[1]; length: number; acts?: Act[] }
const made = (take: Take, view: 'chase' | 'rider'): Moment => ({ take, ear: follow(take, view), length: take.samples.at(-1)!.t });
/** A ridden bend, all of it or a part, at any speed. */ const real = (s: Simulation, view: View, from = 0, to = s.samples.at(-1)!.t, rate = 1): Moment => ({ take: s, ear: camera(s, view), length: Math.min(to - from, s.samples.at(-1)!.t - from) / rate + (to >= s.samples.at(-1)!.t ? 0.8 : 0), acts: [{ at: 0, do: 'play', t: from, rate }] });
/** Revving while it stands: the one thing real recordings of this engine show. */ const blips = () => drive(9, (t) => { const u = t % 3, up = u > 0.8 && u < 1.15, rpm = u < 0.8 ? 1150 : u < 1.2 ? 1150 + (u - 0.8) * 7500 : 1150 + 3000 * Math.exp(-(u - 1.2) / 0.45); return { v: 0, rpm, thr: up ? 0.5 : 0, gear: 1 }; });
const MOMENTS: Record<string, () => Moment> = {
  '01-idle-behind': () => made(drive(8, () => ({ v: 0, rpm: 1150, thr: 0, gear: 1 })), 'chase'),
  '02-revving-behind': () => made(blips(), 'chase'),
  '03-pulling-away-behind': () => made(pull(0.4, 4200, 9), 'chase'),
  '04-full-throttle-behind': () => made(pull(1, 8000, 11), 'chase'), '05-full-throttle-rider': () => made(pull(1, 8000, 11), 'rider'),
  '06-into-the-bend-behind': () => real(ride(12), 'chase', 3.5, 10.5), '07-into-the-bend-rider': () => real(ride(12), 'rider', 3.5, 10.5),
  '08-cruising-behind': () => made(drive(8, () => ({ v: 25, rpm: 3900, thr: 0.22, gear: 4 })), 'chase'), '09-cruising-rider': () => made(drive(8, () => ({ v: 25, rpm: 3900, thr: 0.22, gear: 4 })), 'rider'),
  '10-passing-roadside': () => ({ take: pass(25, 3900, 9, 0.3), ear: post(0, -5), length: 9 }),
  '11-slide-and-fall-behind': () => { const s = ride(0, FALL); return real(s, 'chase', s.crashAt - 2.5); }, '12-slide-and-fall-roadside': () => { const s = ride(0, FALL); return real(s, 'roadside', s.crashAt - 2.5); },
  '13-fall-quarter-speed': () => { const s = ride(0, FALL); return real(s, 'chase', s.crashAt - 0.5, s.crashAt + 1.5, 0.25); },
  '14-wet-fall-behind': () => { const s = ride(0, WETFALL); return real(s, 'chase', s.crashAt - 2.5); },
  '15-rain-rider': () => real(ride(12, WEATHER.rain), 'rider', 0, 10), '16-rain-behind': () => real(ride(12, WEATHER.rain), 'chase', 0, 10), '17-rain-roadside': () => real(ride(0, WEATHER.rain), 'roadside'),
  '18-whole-ride-behind': () => real(ride(12), 'chase'), '19-cobbles-behind': () => real(ride(6), 'chase', 0, 9),
};
for (const [name, make] of Object.entries(MOMENTS)) {
  if (only && !name.includes(only)) continue; const m = make(), { told } = script(m.take, m.ear, m.length, m.acts), at = performance.now(), { L, R } = render(told, m.length), cost = performance.now() - at;
  let peak = 0, sum = 0; for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); sum += (L[i] ** 2 + R[i] ** 2) / 2; } writeFileSync(`${dir}/${name}.wav`, wav(L, R));
  console.log(`${name.padEnd(28)} ${(L.length / SR).toFixed(1).padStart(5)} s  level ${dB(Math.sqrt(sum / L.length)).padStart(6)} dB  peak ${dB(peak).padStart(6)} dB  ${((cost / 1000 / (L.length / SR)) * 100).toFixed(1)}% of one core`);
}
