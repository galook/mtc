/**
 * How far everything on the bike moves on the screen from one picture to the next, how often that movement turns back,
 * and how long a smear the motion blur makes of it. No graphics card needed: it plays the saved bends of tests/scenes.ts.
 *
 *     bun tools/shake.ts                          # every camera, a few bends, asphalt and gravel
 *     bun tools/shake.ts --view rider --fall      # one camera, riding too fast on purpose
 *     bun tools/shake.ts --pace 60,120,mixed      # how the pictures follow each other, in pictures a second
 *     bun tools/shake.ts --fall --calm            # without the shake of the camera after an impact
 *
 * Pixels are those of a picture 1920 wide and 1080 high. BACK=1 rides the bends the other way.
 */
import * as THREE from 'three/webgpu';
import { L } from '../src/physics/bike';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Cameras, type CamMode, type Fall } from '../src/render/cameras';
import { P as LOOK } from '../src/render/post';
import { Rig } from '../src/render/rig';
import { J } from '../src/ride/body';
import { PIECES, PN, shakeAt } from '../src/ride/wreck';
import { applyConditions, type Sample, type Simulation } from '../src/sim';
import { RoadSurface } from '../src/world/surface';
import { ride, SCENES, type Scene } from '../tests/scenes';

const W = 1920, H = 1080, FRAME = 16.7;
type P3 = [number, number, number];
/** Places on the bike in its own frame, with the part that carries them. */
const PARTS: Record<string, [number, P3]> = { 'bar end': [L.steer, [1.045, 0.42, 1.1]], mirror: [L.steer, [1.095, 0.405, 1.27]], dash: [L.main, [1.208, 0, 1.112]], screen: [L.main, [1.21, 0, 1.36]], beak: [L.main, [1.6, 0, 0.87]], tank: [L.main, [0.8, 0, 1.0]], tail: [L.main, [-0.3, 0, 0.85]], 'front axle': [L.fWheel, [1.507, 0, 0.32]], 'rear axle': [L.rWheel, [0, 0, 0.312]] };
const BODY: Record<string, number> = { hand: J.wrL, shoulder: J.shL, 'top of the head': J.top, knee: J.knL };
export interface Row { view: string; part: string; n: number; /** Pixels from one picture to the next, half the time and 19 times out of 20 */ step: [number, number]; /** Share of pictures where it moves back the way it came */ back: number; /** Pixels away from where a steady movement would have put it, halved: how far it trembles */ off: [number, number]; /** Length of the smear */ blur: [number, number] }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), pick = (l: number[], q: number) => (l.length ? l.sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))] : 0);
/** Milliseconds between pictures. `mixed` is a 120 Hz screen on which some pictures miss their turn. */
export const PACE: Record<string, (k: number) => number> = { 60: () => 1000 / 60, 120: () => 1000 / 120, mixed: (k) => (((k * 7919) % 13) / 13 < 0.45 ? 1000 / 120 : 1000 / 60), uneven: (k) => 1000 / 60 + (((k * 7919) % 13) / 13 - 0.5) * 3 };

/** Plays a ride as main.ts does, and calls back with the pose and camera of every picture. */
export function play(q: Scene, s: Simulation, view: CamMode, pace: (k: number) => number, each: (t: number, dt: number, rig: Rig, cam: THREE.PerspectiveCamera, a: Sample, bits: ArrayLike<number> | null, cams: Cameras) => void, o: { from?: number; to?: number; /** Without the camera shake of an impact */ calm?: boolean; c?: Conditions; Cams?: typeof Cameras } = {}) {
  const cam = new THREE.PerspectiveCamera(52, W / H, 0.12, 42000), rig = new Rig(), c = o.c ?? s.c, surf = new RoadSurface(s.road, q.base, c), cams = new (o.Cams ?? Cameras)(cam, (x, y) => surf.height(x, y)); rig.setup(applyConditions(c)); cams.inside = q.inside; cams.mode = view; cams.place(s.road, s.corner.start, s.corner.end, q.trees);
  const sm = s.samples, end = Math.min(o.to ?? 1e9, sm.at(-1)!.t), P = new Float32Array(16), B = new Float32Array(51), Q = new Float32Array(PIECES.length * PN); let T = o.from ?? 0, i = 0, look = 0;
  for (let k = 0; T < end; k++) {
    const ms = pace(k), dt = Math.min(0.06, ms / 1000); T = Math.min(end, T + dt); while (i < sm.length - 2 && sm[i + 1].t <= T) i++;
    const a = sm[i], b = sm[i + 1], f = Math.max(0, Math.min(1, (T - a.t) / (b.t - a.t || 1))), mix = (x: number, y: number) => x + (y - x) * f, sg = a.pose[3] * b.pose[3] + a.pose[4] * b.pose[4] + a.pose[5] * b.pose[5] + a.pose[6] * b.pose[6] < 0 ? -1 : 1; for (let j = 0; j < 16; j++) P[j] = mix(a.pose[j], b.pose[j] * (j > 2 && j < 7 ? sg : 1));
    let body: Float32Array | null = null, bits: Float32Array | null = null; if (b.body) { const from = a.body ?? b.body; for (let j = 0; j < 51; j++) B[j] = mix(from[j], b.body[j]); body = B; }
    if (a.bits) { const y = b.bits ?? a.bits; for (let j = 0; j < Q.length; j++) Q[j] = j % PN === 7 ? a.bits[j] : mix(a.bits[j], y[j]); bits = Q; }
    const r = s.road, ahead = Math.max(1, Math.min(r.n - 2, Math.round((a.s + 6 + a.v * 1.1) / r.ds))), yaw = Math.atan2(2 * (P[3] * P[6] + P[4] * P[5]), 1 - 2 * (P[5] * P[5] + P[6] * P[6])), dl = Math.max(-0.75, Math.min(0.75, wrap(Math.atan2(r.y[ahead] - P[1], r.x[ahead] - P[0]) - yaw))); look += (dl - look) * (k ? 1 - Math.exp(-dt * 5) : 1);
    rig.set(P, body, look, a.brk, 0, bits); const h = b.t - a.t || 1, fall: Fall | null = a.pose[15] ? { t: T, vx: (b.pose[0] - a.pose[0]) / h, vy: (b.pose[1] - a.pose[1]) / h, shake: o.calm ? 0 : shakeAt(s.wreck?.bursts ?? [], T), rider: body ? { x: B[0], y: B[1], z: B[2] } : null } : null;
    cams.film(s, T, false, false); cams.update(rig, a.v, dt, fall); cam.updateMatrixWorld(); each(T, ms, rig, cam, a, bits, cams);
  }
}

/** Rides one bend and measures what is asked for, in the pictures of `when`. */
export function shake(q: Scene, s: Simulation, view: CamMode, pace: (k: number) => number, when: (a: Sample) => boolean, o: { from?: number; to?: number; calm?: boolean; /** Only pictures of this kind of shot */ shot?: string; Cams?: typeof Cameras } = {}): Map<string, { step: number[]; back: number; off: number[]; blur: number[]; n: number }> {
  const out = new Map<string, { step: number[]; back: number; off: number[]; blur: number[]; n: number }>(), v = new THREE.Vector3(), v4 = new THREE.Vector4(); let past: { VP: THREE.Matrix4; at: Map<string, P3>; eye: THREE.Vector3; shot: string; ms: number }[] = [];
  const see = (M: THREE.Matrix4, p: P3): [number, number] | null => { v4.set(p[0], p[2], -p[1], 1).applyMatrix4(M); return v4.w < 0.1 ? null : [(v4.x / v4.w) * 0.5 * W, (v4.y / v4.w) * 0.5 * H]; };
  play(q, s, view, pace, (_t, ms, rig, cam, a, bits, cams) => {
    const at = new Map<string, P3>(); for (const [n, [l, p]] of Object.entries(PARTS)) at.set(n, rig.k.point(l, p) as P3); for (const [n, j] of Object.entries(BODY)) at.set(n, [rig.joints[j * 3], rig.joints[j * 3 + 1], rig.joints[j * 3 + 2]]); if (bits) PIECES.forEach((d, i) => bits[i * PN + 7] && at.set(`loose ${d.name}`, [bits[i * PN], bits[i * PN + 1], bits[i * PN + 2]]));
    past.unshift({ VP: cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse), at, eye: cam.position.clone(), shot: cams.showing, ms }); past.length = Math.min(past.length, 3); if (past.length < 3 || !when(a) || past[0].shot !== past[2].shot || past[0].eye.distanceTo(past[1].eye) > 3 || past[1].eye.distanceTo(past[2].eye) > 3 || (o.shot && past[0].shot !== o.shot)) return; const [A, B, C] = past;
    // things that stand still: the road under the bike, and mountains, which only move when the camera turns
    cam.getWorldDirection(v); const k = rig.k.P, far: P3 = [cam.position.x + v.x * 3000, -(cam.position.z + v.z * 3000), cam.position.y + v.y * 3000], add = (n: string, p: P3) => { for (const f of past) f.at.set(n, p); }; add('road under the bike', [k[0], k[1], k[2] - 0.45]); add('mountains', far); // the same place, looked at with three cameras
    for (const [n, p] of A.at) {
      const p1 = B.at.get(n), p2 = C.at.get(n); if (!p1 || !p2) continue; const x = see(A.VP, p), y = see(B.VP, p1), z = see(C.VP, p2); if (!x || !y || !z || Math.abs(x[0]) > W / 2 || Math.abs(x[1]) > H / 2) continue;
      const d = [x[0] - y[0], x[1] - y[1]], e = [y[0] - z[0], y[1] - z[1]], l = Math.hypot(...d), u = A.ms / B.ms, key = n.startsWith('loose') ? 'loose parts' : n; let r = out.get(key); if (!r) out.set(key, (r = { step: [], back: 0, off: [], blur: [], n: 0 }));
      // the smear, by the same rules as in src/render/post.ts
      const sh = Math.min(1, (0.5 * FRAME) / ms), j = LOOK.jolt?.value ?? { x: 0, y: 0, z: 0 }, own = LOOK.own?.value ?? 0, ty = Math.tan((cam.fov * Math.PI) / 360), tx = ty * cam.aspect, X = (x[0] / W) * 2 * tx, Y = (x[1] / H) * 2 * ty, q = j.y * X - j.x * Y, away = v4.set(p[0], p[2], -p[1], 1).applyMatrix4(cam.matrixWorldInverse).z, seen = own && -away < own ? 0 : 1;
      const bx = Math.min(0.04 * W, Math.abs(d[0] - ((j.y + j.z * Y + X * q) / tx) * 0.5 * W) * sh * seen), by = Math.min(0.04 * H, Math.abs(d[1] - ((-j.x - j.z * X + Y * q) / ty) * 0.5 * H) * sh * seen); r.n++; r.step.push(l); r.off.push(Math.hypot(d[0] - e[0] * u, d[1] - e[1] * u) / 2); r.blur.push(Math.hypot(bx, by)); if (d[0] * e[0] + d[1] * e[1] < 0 && l > 0.5 && Math.hypot(...e) > 0.5) r.back++;
    }
  }, o); return out;
}

if (import.meta.main) {
  const args = process.argv.slice(2), opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d), views = opt('view', 'chase,rider,roadside,drone,orbit,replay').split(',') as CamMode[], names = opt('bend', 'Furka Pass 1,Stelvio 2,Červenohorské sedlo 2,Tremola, Gotthard 1').split(/,(?! )/), fall = args.includes('--fall'), back = !!process.env.BACK;
  const kinds: [string, Partial<Conditions>][] = fall ? [['asphalt', { surface: 'sma', cornerSpeed: Number(opt('speed', '95')) }]] : [['asphalt', { surface: 'sma' }], ['gravel', { surface: 'gravel' }], ['cobbles', { surface: 'sett' }]]; const only = opt('on', ''), only2 = opt('part', '');
  for (const pace of opt('pace', '60').split(',')) for (const [kind, c] of kinds) {
    if (only && !only.split(',').includes(kind)) continue; const rides = SCENES.filter((q) => names.some((n) => q.name === n || n === 'all')).map((q) => [q, ride(q, back, c)] as const);
    for (const view of views) {
      const sum = new Map<string, { step: number[]; back: number; off: number[]; blur: number[]; n: number }>(); for (const [q, s] of rides) for (const [k, r] of shake(q, s, view, PACE[pace], (a) => !!a.pose[15] === fall && (!fall || a.t < s.crashAt + 6) && a.t > 0.5, { from: fall ? Math.max(0, s.crashAt - 2) : 0, shot: opt('shot', ''), calm: args.includes('--calm') })) { const t = sum.get(k); if (!t) sum.set(k, r); else { t.n += r.n; t.back += r.back; for (const f of ['step', 'off', 'blur'] as const) t[f].push(...r[f]); } }
      console.log(`\n${view}, ${kind}${fall ? ', after a fall' : ''}, ${pace} pictures a second${''.padEnd(4)}moves px        off a line px   turns back   smear px`); for (const [k, r] of sum) if (!only2 || only2.split(',').includes(k)) console.log(`  ${k.padEnd(22)}${[pick(r.step, 0.5), pick(r.step, 0.95), pick(r.off, 0.5), pick(r.off, 0.95)].map((x) => x.toFixed(1).padStart(7)).join('')}   ${((100 * r.back) / r.n).toFixed(0).padStart(5)}%   ${[pick(r.blur, 0.5), pick(r.blur, 0.95)].map((x) => x.toFixed(1).padStart(6)).join('')}`);
    }
  }
}
