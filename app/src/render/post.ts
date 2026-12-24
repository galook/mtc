import * as THREE from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { clamp, convertToTexture, diffuseColor, dot, float, Fn, fract, getViewPosition, If, int, ivec2, Loop, max, min, mix, mrt, normalView, output, packNormalToRGB, pass, positionView, roughness, sample, screenCoordinate, smoothstep, sRGBTransferOETF, uniform, unpackRGBToNormal, uv, vec2, vec3, vec4, velocity, viewportUV } from 'three/tsl';

/** Values the picture depends on; the view sets them when the conditions change. */
export const P = { expo: uniform(1), sat: uniform(1.12), wb: uniform(new THREE.Vector3(1, 1, 1)), sky: uniform(new THREE.Color(0.6, 0.7, 0.85)), /** How much of the view a metre of air takes away */ murk: uniform(0), /** Exposure time as a share of the time between two frames */ shutter: uniform(0), /** How far an impact turned the camera since the last picture, about its own axes. That shaking is left out of the motion blur */ jolt: uniform(new THREE.Vector3()), /** Nothing closer than this many metres smears: the bike one sits on, seen from the helmet. 0 when it does not apply */ own: uniform(0) };

/** 1 in the wet, when reflections are traced. */
export const WET = uniform(0);

/**
 * From the scene to the finished picture: light bounced between surfaces, reflections on wet
 * roads, antialiasing, motion blur, glow and the film-like tone curve. Reflections are traced only
 * in the wet, but always belong to it: a second picture for rain held the ride up when it started.
 */
export function picture(r: THREE.WebGPURenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera): THREE.RenderPipeline {
  const p = pass(scene, cam), out = mrt({ output, normal: vec4(packNormalToRGB(normalView), roughness), albedo: diffuseColor, /* and how far away it is, for the motion blur */ velocity: vec4(velocity, positionView.z.negate().min(60000), 1) }), over = () => new THREE.BlendMode(THREE.MaterialBlending); for (const k of ['normal', 'albedo', 'velocity']) out.setBlendMode(k, over()); p.setMRT(out); for (const k of ['normal', 'albedo']) p.getTexture(k).type = THREE.UnsignedByteType;
  const col = p.getTextureNode('output'), dep = p.getTextureNode('depth'), nor = p.getTextureNode('normal'), alb = p.getTextureNode('albedo'), vel = p.getTextureNode('velocity'), normal = sample((q: any) => unpackRGBToNormal(nor.sample(q).rgb)) as any;
  const gi = ssgi(col as any, dep as any, normal, cam) as any; gi.sliceCount.value = 1; gi.stepCount.value = 6; gi.radius.value = 6; gi.thickness.value = 1; gi.giIntensity.value = 4; gi.aoIntensity.value = 1.1; gi.resolutionScale = 0.5; gi.useLinearThickness.value = true;
  // the traced light is grainy: average a few neighbours that lie on the same surface
  const soft = Fn(() => { const c = uv(), z = getViewPosition(c, dep.sample(c).r, uniform(cam.projectionMatrixInverse) as any).z, n = normal.sample(c), sum = vec4(0).toVar(), w = float(0).toVar(), px = vec2(1).div(vec2((dep as any).size())) as any; for (const [x, y] of [[0, 0], [-2.5, -1], [1, -2.5], [2.5, 1], [-1, 2.5], [-4.5, 3], [3.5, 4.5], [4.5, -3.5], [-3.5, -4.5]]) { const q = c.add(px.mul(vec2(x, y))), zq = getViewPosition(q, dep.sample(q).r, uniform(cam.projectionMatrixInverse) as any).z, k = max(0, dot(n, normal.sample(q))).pow(6).mul(zq.sub(z).abs().div(z.abs().mul(0.012).add(0.02)).negate().exp()).add(1e-4); sum.addAssign(vec4(gi.getGINode().sample(q).rgb, gi.getAONode().sample(q).r).mul(k)); w.addAssign(k); } return sum.div(w); })();
  const g = convertToTexture(soft) as any; g.setResolutionScale(0.6); const /* fog lies in front of the surface, so light on the surface fades with it */ clear = getViewPosition(uv(), dep.r, uniform(cam.projectionMatrixInverse) as any).z.mul(P.murk).mul(0.85).exp() as any; let lit = col.rgb.mul(mix(float(1), g.a, clear.mul(0.85))).add(alb.rgb.mul(g.rgb).mul(clear)) as any;
  {
    const refl = ssr(col as any, dep as any, normal, { roughnessNode: nor.a as any, reflectNonMetals: true, camera: cam } as any) as any; refl.maxDistance.value = 45; refl.thickness.value = 0.6; refl.quality.value = 0.25; refl.resolutionScale = 0.4; refl.maxLuminance.value = 50; const trace = refl.updateBefore.bind(refl); refl.updateBefore = (f: any) => { if (WET.value) trace(f); };
    // what the sky map put there is swapped for what really stands in that direction
    const hit = refl.getBlurredTextureNode(nor.a), v = getViewPosition(uv(), dep.r, uniform(cam.projectionMatrixInverse) as any).normalize().negate(), away = float(1).sub((dot(normal, v) as any).max(0)).max(0) as any, f = away.pow(5).mul(0.97).add(0.03).mul(smoothstep(0.5, 0.12, nor.a)).mul(clear) as any; lit = (WET.greaterThan(0) as any).select(max(lit.add(hit.rgb.sub(P.sky.mul(hit.a)).mul(f)), lit.mul(0.25)), lit);
  }
  const aa = traa(vec4(lit, 1) as any, dep, vel, cam) as any, still = convertToTexture((sharpen as any)(aa, 0.3)) as any;
  // half a frame of movement, like a camera shutter
  const size = vec2((still as any).size()) as any, lens = uniform(cam.projectionMatrixInverse) as any, tan = vec2(lens.element(0).x, lens.element(1).y) as any;
  /** What moves at `q`: how far it smears, as a share of the picture, and how far away it is. `shook` is how far an impact alone moved it. */
  const passing = (q: any, shook: any) => { const v = vel.load(ivec2(q.mul(size).clamp(vec2(0), size.sub(1)))) as any; return vec3(clamp(v.xy.sub(shook).mul(vec2(0.5, -0.5)).mul(P.shutter), -0.04, 0.04).mul(smoothstep(P.own, P.own.mul(1.2).add(1e-4), v.z)), v.z.max(0.01)) as any; };
  const moved = Fn(() => {
    const c = uv() as any, e = c.mul(vec2(2, -2)).add(vec2(-1, 1)).mul(tan) as any, j = P.jolt as any, k = j.y.mul(e.x).sub(j.x.mul(e.y)), shook = vec2(j.y.add(j.z.mul(e.y)).add(e.x.mul(k)), j.x.add(j.z.mul(e.x)).sub(e.y.mul(k)).negate()).div(tan).toVar();
    const here = passing(c, shook).toVar(), d = here.xy, long = d.mul(size).length().toVar(), s = vec4((still as any).sample(c).level(0).rgb, 1).toVar();
    (If as any)(long.greaterThan(1), () => {
      // a sample every five pixels, begun at a different place in every pixel: too few of them show as ghosts side by side
      const n = clamp(long.div(5), 4, 14).ceil().toVar(), p = screenCoordinate.xy as any, first = fract(fract(p.x.mul(0.06711056).add(p.y.mul(0.00583715))).mul(52.9829189)).toVar(), along = d.div(dot(d, d)).mul(0.5).toVar();
      (Loop as any)({ start: int(0), end: int(n), type: 'int', condition: '<' }, ({ i }: any) => {
        const t = float(i).add(first).div(n).sub(0.5).toVar(), q = c.add(d.mul(t)).toVar(), there = passing(q, shook).toVar(), reach = dot(there.xy, along).max(0).toVar();
        // what is seen there counts if it came past here itself, or was uncovered from behind. A mirror in front of the road does neither
        const w = max(smoothstep(reach.mul(1.5).add(0.02), reach, t.abs()), smoothstep(1.02, 1.15, there.z.div(here.z))); s.addAssign(vec4((still as any).sample(q).level(0).rgb, 1).mul(w));
      });
    });
    return s.rgb.div(s.a);
  })();
  const shot = convertToTexture(vec4(moved.mul(P.expo), 1)) as any, glow = bloom(convertToTexture(vec4(min(shot.rgb, vec3(5)), 1)) as any, 0.075, 0.55, 1.1), vig = smoothstep(1.05, 0.25, viewportUV.sub(0.5).length()).mul(0.2).add(0.8), sum = shot.rgb.add(glow.rgb).mul(P.wb).mul(vig);
  for (const t of [g, aa.beautyNode, still, shot, glow.inputNode]) if (t.isRTTNode) t.renderTarget.depthBuffer = false; // nothing reads them, and each is as big as the screen
  // the curve of photo film: straight middle, soft highlights, and shade that stays open enough to ride in. Less colour in the dark, or shade under a clear sky turns blue
  const x = max(sum, vec3(0)).mul(0.6) as any, film = x.mul(x.mul(2.51).add(0.09)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)).clamp(0, 1) as any, k = sRGBTransferOETF(film) as any, l = dot(k, vec3(0.3, 0.55, 0.15)) as any, grey = dot(k, vec3(0.25, 0.6, 0.15)) as any, post = new THREE.RenderPipeline(r, vec4(clamp(mix(vec3(grey), k, mix(float(0.6), P.sat, smoothstep(0.04, 0.42, l) as any) as any), vec3(0), vec3(1)), 1) as any); post.outputColorTransform = false; (post as any).gi = gi; return post;
}
