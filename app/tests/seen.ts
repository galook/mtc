import * as THREE from 'three/webgpu';
import { L } from '../src/physics/bike';
import { Cameras, type CamMode, type Fall } from '../src/render/cameras';
import { Rig } from '../src/render/rig';
import { Sight } from '../src/render/sight';
import { applyConditions, type Sample, type Simulation } from '../src/sim';
import { RoadSurface } from '../src/world/surface';
import { defaults } from '../src/physics/conditions';
import type { Scene } from './scenes';

/** Places on the bike, in its own frame, and joints of the rider: wheels, engine, tank, tail, then chest, head and knees. */
const BIKE = [[1.507, 0, 0.32], [0, 0, 0.312], [0.85, 0, 0.45], [0.75, 0, 0.95], [-0.1, 0, 0.85]], BODY = [2, 4, 9, 15];
/** Bars, dash, screen and mirrors, for the view from the helmet. */
const COCKPIT: Record<string, [number, number[]][]> = { grips: [[L.steer, [1.045, 0.42, 1.1]], [L.steer, [1.045, -0.42, 1.1]]], dash: [[L.main, [1.238, 0, 1.08]]], screen: [[L.main, [1.21, 0, 1.36]]], mirrors: [[L.steer, [1.095, 0.405, 1.27]], [L.steer, [1.095, -0.405, 1.27]]] };
export interface Seen { /** Share of the ride with at least half of the bike and rider in the picture and nothing in front; after a fall, of either */ ride: number; bend: number; crash: number; /** Longest time out of sight [s] */ gap: number; cuts: number; /** Cuts to a picture that does not show the bike */ bad: number; parts: Record<string, number>; log: string[] }
export interface Look { t: number; from: string; share: number; tall: number; /** How far from the middle of the picture bike and rider are, 1 being the edge; 9 when something hides them */ off: [number, number]; eye: THREE.Vector3; dir: THREE.Vector3; fov: number }

/** Plays a recorded ride through one of the views and measures, picture by picture, how much of the bike it shows. */
export function watch(q: Scene, s: Simulation, view: CamMode, o: { aspect?: number; calm?: boolean; rate?: number; /** Jump straight to this moment and play from there */ from?: number; /** Seconds to stay on the last moment, as the app does when a ride is over */ hold?: number; /** As while someone is still riding: the cameras only know what has happened so far */ live?: boolean; Cams?: typeof Cameras; each?: (l: Look) => void } = {}): Seen {
  const cam = new THREE.PerspectiveCamera(52, o.aspect ?? 1.6, 0.12, 42000), rig = new Rig(), c = { ...defaults(), surface: q.surface }, surf = new RoadSurface(s.road, q.base, c), ground = (x: number, y: number) => surf.height(x, y), sight = new Sight(ground, q.trees, q.inside, s.solids); rig.setup(applyConditions(c));
  const cams = new (o.Cams ?? Cameras)(cam, ground); cams.inside = q.inside; cams.mode = view; cams.place(s.road, s.corner.start, s.corner.end, q.trees); const sm = s.samples, end = sm.at(-1)!.t, dt = 1 / 30, rate = o.rate ?? 1, out: Seen = { ride: 0, bend: 0, crash: 0, gap: 0, cuts: 0, bad: 0, parts: Object.fromEntries(Object.keys(COCKPIT).map((k) => [k, 0])), log: [] };
  const past: Sample[] = []; let i = 0, n = 0, nb = 0, nc = 0, lost = 0, look = 0; const v = new THREE.Vector3(), was = new THREE.Vector3(), eye = new THREE.Vector3(), inFrame = (p: ArrayLike<number>, low = -0.98) => { v.set(p[0], p[2], -p[1]).project(cam); return v.z < 1 && Math.abs(v.x) < 0.98 && v.y > low && v.y < 0.98; };
  for (let k = 0, T = 0; (T = Math.round(((o.from ?? 0) + k * dt * rate) * 1e6) / 1e6) <= end + (o.hold ?? 0); k++) { // not added up, so that every speed plays exactly the same moments
    T = Math.min(T, end);
    while (i < sm.length - 2 && sm[i + 1].t <= T) i++; const a = sm[i], b = sm[i + 1], h = b.t - a.t || 1, r = s.road;
    const ahead = Math.max(1, Math.min(r.n - 2, Math.round((a.s + 6 + a.v * 1.1) / r.ds))), P = a.pose, yaw = Math.atan2(2 * (P[3] * P[6] + P[4] * P[5]), 1 - 2 * (P[5] * P[5] + P[6] * P[6])), to = Math.atan2(r.y[ahead] - P[1], r.x[ahead] - P[0]), dl = Math.max(-0.75, Math.min(0.75, Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)))); look += (dl - look) * (k ? 1 - Math.exp(-dt * 5) : 1);
    rig.set(P, a.body, look, 0, 0, a.bits); const fall: Fall | null = P[15] ? { t: T, vx: (b.pose[0] - P[0]) / h, vy: (b.pose[1] - P[1]) / h, shake: 0, rider: a.body ? { x: a.body[0], y: a.body[1], z: a.body[2] } : null } : null;
    if (o.live) while (past.length <= i) past.push(sm[past.length]);
    (cams as any).film?.(o.live ? { ...s, samples: past, road: s.road, corner: s.corner, solids: s.solids, crashAt: P[15] ? s.crashAt : -1 } : s, T, !!o.live, !!o.calm); /* its cuts are planned over many pictures; what is judged here is the finished plan */ while (view === 'replay' && !o.live && (cams as any).planned === false) (cams as any).film?.(o.live ? { ...s, samples: past, road: s.road, corner: s.corner, solids: s.solids, crashAt: P[15] ? s.crashAt : -1 } : s, T, !!o.live, !!o.calm); was.copy(eye); cams.update(rig, a.v, dt, fall); cam.updateMatrixWorld(); eye.copy(cam.position); if (k % 3 && !(k && was.distanceTo(eye) > 3)) continue;
    const e = [eye.x, -eye.z, eye.y], pts: ArrayLike<number>[] = [...BIKE.map((p) => rig.k.point(L.main, p)), ...BODY.map((j) => Array.from(rig.joints.slice(j * 3, j * 3 + 3)))]; const see = (l: ArrayLike<number>[]) => l.reduce((v, p) => v + (inFrame(p) ? sight.clear(e, p) : 0), 0) / l.length; let share = see(pts); if (P[15]) share = Math.max(share, see(pts.slice(0, 5)), see(pts.slice(5))); // once they are apart, the bike or the rider will do
    const top = pts[6], low = [top[0], top[1], ground(top[0], top[1])], y1 = v.set(top[0], top[2], -top[1]).project(cam).y, y0 = v.set(low[0], low[2], -low[1]).project(cam).y, tall = Math.abs(y1 - y0) / 2, cut = k > 0 && was.distanceTo(eye) > 3;
    const from = (cams as any).showing ?? view; if (view === 'rider' || from === 'helmet') { let all = 0; for (const [name, l] of Object.entries(COCKPIT)) { const f = l.filter(([link, p]) => inFrame(rig.k.point(link, p), -0.72)).length / l.length; out.parts[name] += f; all += f; } share = all / 4; }
    const off = [pts.slice(0, 5), pts.slice(5)].map((l, j) => { if (l.reduce((v, p) => v + sight.clear(e, p), 0) / l.length < 0.5) return 9; const p = pts[j ? 6 : 2]; v.set(p[0], p[2], -p[1]).project(cam); return v.z < 1 ? Math.max(Math.abs(v.x), Math.abs(v.y)) : 9; }) as [number, number]; o.each?.({ t: T, from, share, tall, off, eye: eye.clone(), dir: cam.getWorldDirection(new THREE.Vector3()), fov: cam.fov }); const ok = share >= 0.5; if (cut) { out.cuts++; if (!ok) { out.bad++; out.log.push(`${T.toFixed(1)} s: cut to ${from} with ${(share * 100).toFixed(0)}% of the bike`); } } if (k % 3) continue;
    n++; if (ok) { out.ride++; lost = 0; } else { lost += 3 * dt * rate; out.gap = Math.max(out.gap, lost); } const st = a.s / r.ds; if (P[15]) { nc++; if (ok) out.crash++; } else if (st >= s.corner.start && st <= s.corner.end) { nb++; if (ok) out.bend++; }
  }
  out.ride /= n; out.bend /= nb || 1; out.crash = nc ? out.crash / nc : 1; for (const k in out.parts) out.parts[k] /= n; return out;
}
