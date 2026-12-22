import * as THREE from 'three/webgpu';
import { abs, dFdx, dFdy, dot, float, Fn, fract, materialColor, max, min, mix, mx_noise_float, normalGeometry, normalViewGeometry, positionGeometry, positionView, sign, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { J, REST } from '../ride/body';
import { mirrorGlow, mirrorOff } from './mirrors';
import { overlay } from './overlay';

/* Surface detail for the bike and its rider. The models carry shapes and plain colours only; grain, folds,
   seams, dust and wear are worked out here from the place on the model, so they stay put as it moves. */
type N = any;
const P = positionGeometry as N, noise = (k: number, o = 0) => mx_noise_float(P.mul(k).add(o)) as N, away = positionView.z.negate() as N, close = (m: number) => smoothstep(m, m * 0.35, away) as N;
/** Tilts the surface as if it had the height `h`, in metres. */
const raised = (h: N) => Fn(() => { const n = normalViewGeometry.toVar() as N, a = dFdx(positionView) as N, b = dFdy(positionView) as N, r1 = b.cross(n), r2 = n.cross(a), d = a.dot(r1).toVar() as N, k = h.toVar(); return n.mul(abs(d).max(1e-12)).sub((r1.mul(dFdx(k)).add(r2.mul(dFdy(k)))).mul(sign(d))).normalize(); })() as N;
const line = (d: N, w: number) => smoothstep(w, w * 0.45, abs(d)) as N;
/** Road dust: more of it low down and facing forward, in uneven patches. */
const dust = (top: number, most: number) => smoothstep(top, top * 0.35, P.z.add(noise(9).mul(0.12))).mul(noise(23, 4).mul(0.35).add(0.65)).mul(most).clamp(0, 1) as N, DUST = vec3(0.17, 0.145, 0.112);

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.Texture { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
/** The number plate, also used by the film export. */
export const plate = () => canvas(720, 480, (g) => { g.fillStyle = '#eeeeea'; g.fillRect(0, 0, 720, 480); g.strokeStyle = '#16181c'; g.lineWidth = 10; g.beginPath(); g.roundRect(16, 16, 688, 448, 34); g.stroke(); g.fillStyle = '#14161a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 200px "Arial Narrow", Arial, sans-serif'; g.fillText('TS', 360, 140); g.fillText('12 046', 360, 345); g.fillStyle = '#8d9096'; for (const x of [70, 650]) { g.beginPath(); g.arc(x, 140, 13, 0, 7); g.fill(); } });
const badge = () => canvas(1024, 256, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 256); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic 800 190px Arial, sans-serif'; g.fillText('1200', 512, 136); g.fillRect(120, 230, 784, 12); });

export function finish(group: THREE.Object3D, wet: N): void {
  const mats = new Set<N>(); group.traverse((o: N) => { if (o.isMesh) mats.add(o.material); }); const damp = (c: N, k = 0.45) => c.mul(wet.mul(-k).add(1));
  const metal = (m: N, grain: number, deep: number, dirt: [number, number], wear = 0) => { const d = dust(...dirt), n = noise(38, 2); m.colorNode = damp(mix((materialColor as N).mul(n.mul(0.16).add(1)), DUST, d), 0.15); m.roughnessNode = mix(float(m.roughness).add(noise(70).mul(0.09)).add(wear), float(0.9), d).sub(wet.mul(0.12)).clamp(0.05, 1); m.metalnessNode = float(m.metalness).mul(d.oneMinus()); if (deep) m.normalNode = raised(noise(grain).mul(deep).mul(close(4))); };
  for (const m of mats) switch (m.name) {
    case 'cast': case 'silver': case 'cover': metal(m, 620, 0.00016, [0.62, 0.6]); break;
    case 'grey': case 'frame': case 'core': metal(m, 480, 0.0001, [0.6, 0.55]); break;
    case 'alu': case 'steel': case 'rim': case 'spring': metal(m, 0, 0, [0.45, 0.35]); break;
    case 'disc': { const r = min(P.xz.sub(vec2(1.507, 0.32)).length(), P.xz.sub(vec2(0, 0.312)).length()) as N, g = mx_noise_float(vec2(r.mul(2600), 0)) as N; m.colorNode = (materialColor as N).mul(g.mul(0.22).add(1)); m.roughnessNode = float(0.42).add(g.mul(0.14)); break; }
    // hot steel turns straw, then violet and blue towards the cylinders
    case 'header': case 'ti': { const t = smoothstep(0.55, 0.98, P.x.add(noise(16).mul(0.08))) as N, c = mix(mix(vec3(0.5, 0.46, 0.4), vec3(0.5, 0.34, 0.16), smoothstep(0, 0.4, t)), mix(vec3(0.3, 0.17, 0.3), vec3(0.13, 0.2, 0.36), smoothstep(0.7, 1, t)), smoothstep(0.45, 0.75, t)); m.colorNode = mix(c, DUST, dust(0.42, 0.35)); m.roughnessNode = float(0.3).add(noise(55).mul(0.1)); break; }
    case 'plastic': case 'rubber': { const d = dust(0.75, 0.5); m.colorNode = damp(mix((materialColor as N).mul(noise(6).mul(0.3).add(1.15)), DUST, d), 0.2); m.roughnessNode = float(m.roughness).add(noise(240).mul(0.1).mul(close(5))).sub(wet.mul(0.3)); m.normalNode = raised(noise(1300).mul(0.00011).mul(close(2.2))); break; }
    case 'gloss_black': m.colorNode = mix(materialColor as N, DUST, dust(0.95, 0.18)); m.roughnessNode = float(0.2).add(noise(90).mul(0.08)); break;
    case 'seat': { const side = line(abs(P.y).sub(0.098), 0.0022), across = line(P.x.sub(0.235), 0.0024), seam = max(side, across), st = max(line(abs(P.y).sub(0.093), 0.0011).mul(smoothstep(0.35, 0.5, abs(fract(P.x.mul(170)).sub(0.5)).mul(2))), line(P.x.sub(0.241), 0.0011).mul(smoothstep(0.35, 0.5, abs(fract(P.y.mul(170)).sub(0.5)).mul(2)))) as N; const worn = smoothstep(0.11, 0, P.xy.sub(vec2(0.45, 0)).length()) as N; m.colorNode = damp(mix((materialColor as N).mul(noise(14).mul(0.25).add(1.2)).mul(seam.mul(-0.7).add(1)), vec3(0.16), st.mul(close(4)).mul(0.8)), 0.2); m.roughnessNode = float(0.74).sub(worn.mul(0.2)).add(noise(400).mul(0.08)).sub(wet.mul(0.35)); m.normalNode = raised(noise(760).mul(0.00016).mul(close(3)).sub(seam.mul(0.0016)).add(noise(11).mul(0.0014))); break; }
    case 'paint': { // fine metal flake, a badge on the flanks of the tank, dust thrown up on the beak
      const flake = smoothstep(0.25, 0.7, noise(2600)).mul(close(3.5)) as N, u = P.x.sub(0.9).div(0.15) as N, v = P.z.sub(0.905).div(0.0375) as N, inside = u.abs().lessThan(0.5).and(v.abs().lessThan(0.5)).and((normalGeometry as N).y.mul(sign(P.y)).greaterThan(0.45)) as N, ink = texture(badge(), vec2(u.mul(sign(P.y)).negate().add(0.5), v.add(0.5))).r.mul(inside.select(float(1), float(0))) as N; m.colorNode = mix(mix((materialColor as N).mul(flake.mul(0.55).add(0.95)), vec3(0.78), ink), DUST, dust(0.98, 0.14)); m.roughnessNode = float(0.36).add(noise(30).mul(0.05)); break; }
    case 'plate': m.colorNode = mix(texture(plate(), vec2(P.y.div(-0.18).add(0.5), P.z.sub(0.541).div(0.119))).rgb, DUST, dust(0.72, 0.5).mul(0.6)); break;
    case 'dash': m.emissiveNode = vec3(0.02, 0.05, 0.06).mul(smoothstep(0.045, 0.02, abs(P.y.add(0.04)))); break;
    case 'mirror': m.colorNode = (materialColor as N).mul(mirrorOff()); m.emissiveNode = mirrorGlow(); break;
    case 'screen': m.mrtNode = overlay(); m.roughnessNode = float(0.05).add(noise(45).mul(0.05)); break;
    case 'leather': cloth(m, wet); break;
    case 'helmet': m.roughnessNode = float(0.14).add(noise(60).mul(0.06)).add(smoothstep(0.35, 0.7, noise(7)).mul(0.1)); m.colorNode = vec3(1).mul(noise(5).mul(0.05).add(0.97)); break;
    case 'hard': m.normalNode = raised(noise(900).mul(0.0001).mul(close(2.5))); break;
  }
}

/** Riding suit: woven shell, folds gathering at the joints, stitched panel seams, a zip and road grime. */
function cloth(m: N, wet: N): void {
  const joint = (i: number, r: number) => { const q = REST[i]; return P.sub(vec3(q[0], q[1], q[2])).length().div(r).pow(2).negate().exp() as N; }, near = max(max(max(joint(J.elL, 0.1), joint(J.elR, 0.1)), max(joint(J.knL, 0.12), joint(J.knR, 0.12))), max(max(joint(J.shL, 0.11), joint(J.shR, 0.11)), max(joint(J.waist, 0.17), max(joint(J.hipL, 0.13), joint(J.hipR, 0.13))))) as N;
  // creases run across a limb: stretch the pattern sideways and let it wander
  const wander = vec3(noise(6), noise(6, 9), noise(6, 21)).mul(0.055), crease = (k: N, o: number) => abs(mx_noise_float(P.add(wander).mul(k).add(o)) as N).oneMinus().pow(3) as N, folds = crease(vec3(17, 9, 30), 0).mul(0.6).add(crease(vec3(34, 20, 52), 5).mul(0.4)).mul(near.mul(0.8).add(0.2)).toVar() as N;
  const torso = smoothstep(0.235, 0.215, abs(P.y)).mul(smoothstep(0.93, 0.96, P.z)) as N, legs = smoothstep(0.93, 0.9, P.z) as N, chest = abs(P.y).sub(0.135) as N, yoke = P.z.sub(1.335) as N, leg = P.x.sub(0.5) as N, cut = max(max(line(chest, 0.0021), line(yoke, 0.0021)).mul(torso), line(leg, 0.0021).mul(legs).mul(smoothstep(0.55, 0.6, P.z))).mul(close(7)) as N;
  const dash = (t: N) => smoothstep(0.3, 0.5, abs(fract(t.mul(190)).sub(0.5)).mul(2)) as N, sewn = max(max(line(abs(chest).sub(0.006), 0.0011).mul(dash(P.z)), line(abs(yoke).sub(0.006), 0.0011).mul(dash(P.y))).mul(torso), line(abs(leg).sub(0.006), 0.0011).mul(dash(P.z)).mul(legs).mul(smoothstep(0.55, 0.6, P.z))) as N, zip = line(P.y, 0.0055).mul(torso).mul(step0((normalGeometry as N).x)) as N;
  const weave = P.x.mul(2100).sin().mul(P.z.mul(2100).sin()).add(P.y.mul(2100).sin().mul(P.z.mul(2100).cos())).mul(0.5) as N, d = dust(0.95, 0.42), c = float(1).add(noise(5, 3).mul(0.14)).add(noise(48).mul(0.07)).add(weave.mul(0.09).mul(close(2.6))).mul(folds.mul(-0.2).add(1.06)).mul(cut.mul(-0.6).add(1)) as N;
  // the model's own colours are multiplied in afterwards, so everything here is a share of them
  m.colorNode = vec3(c).mul(sewn.mul(close(4)).mul(0.35).add(1)).mul(zip.mul(-0.75).add(1)).mul(mix(vec3(1), vec3(0.92, 0.84, 0.72), d)).mul(wet.mul(-0.38).add(1));
  m.roughnessNode = float(0.86).add(noise(120).mul(0.06)).sub(wet.mul(0.42)); m.normalNode = raised(folds.mul(0.0075).sub(cut.mul(0.0016)).add(sewn.mul(0.0003)).add(weave.mul(0.00009).mul(close(2))).add(noise(210).mul(0.00016).mul(close(5)))); void dot;
}
const step0 = (x: N) => smoothstep(0.2, 0.4, x) as N;
