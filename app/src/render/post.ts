import * as THREE from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { clamp, convertToTexture, diffuseColor, dot, float, Fn, getViewPosition, Loop, max, min, mix, mrt, normalView, output, packNormalToRGB, pass, renderOutput, roughness, sample, smoothstep, uniform, unpackRGBToNormal, uv, vec2, vec3, vec4, velocity, viewportUV } from 'three/tsl';

/** Values the picture depends on; the view sets them when the conditions change. */
export const P = { expo: uniform(1), sat: uniform(1.2), wb: uniform(new THREE.Vector3(1, 1, 1)), sky: uniform(new THREE.Color(0.6, 0.7, 0.85)), /** How much of the view a metre of air takes away */ murk: uniform(0), /** Exposure time as a share of the time between two frames */ shutter: uniform(0) };

/**
 * From the scene to the finished picture: light bounced between surfaces, reflections on wet
 * roads, antialiasing, motion blur, glow and the film-like tone curve. The wet version traces
 * reflections as well, so it is only built once it rains.
 */
export function picture(r: THREE.WebGPURenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, wet: boolean): THREE.RenderPipeline {
  const p = pass(scene, cam), out = mrt({ output, normal: vec4(packNormalToRGB(normalView), roughness), albedo: diffuseColor, velocity }), over = () => new THREE.BlendMode(THREE.MaterialBlending); for (const k of ['normal', 'albedo', 'velocity']) out.setBlendMode(k, over()); p.setMRT(out); for (const k of ['normal', 'albedo']) p.getTexture(k).type = THREE.UnsignedByteType;
  const col = p.getTextureNode('output'), dep = p.getTextureNode('depth'), nor = p.getTextureNode('normal'), alb = p.getTextureNode('albedo'), vel = p.getTextureNode('velocity'), normal = sample((q: any) => unpackRGBToNormal(nor.sample(q).rgb)) as any;
  const gi = ssgi(col as any, dep as any, normal, cam) as any; gi.sliceCount.value = 1; gi.stepCount.value = 6; gi.radius.value = 6; gi.thickness.value = 1; gi.giIntensity.value = 6; gi.aoIntensity.value = 1.1; gi.resolutionScale = 0.5; gi.useLinearThickness.value = true;
  // the traced light is grainy: average a few neighbours that lie on the same surface
  const soft = Fn(() => { const c = uv(), z = getViewPosition(c, dep.sample(c).r, uniform(cam.projectionMatrixInverse) as any).z, n = normal.sample(c), sum = vec4(0).toVar(), w = float(0).toVar(), px = vec2(1).div(vec2((dep as any).size())) as any; for (const [x, y] of [[0, 0], [-2.5, -1], [1, -2.5], [2.5, 1], [-1, 2.5], [-4.5, 3], [3.5, 4.5], [4.5, -3.5], [-3.5, -4.5]]) { const q = c.add(px.mul(vec2(x, y))), zq = getViewPosition(q, dep.sample(q).r, uniform(cam.projectionMatrixInverse) as any).z, k = max(0, dot(n, normal.sample(q))).pow(6).mul(zq.sub(z).abs().div(z.abs().mul(0.012).add(0.02)).negate().exp()).add(1e-4); sum.addAssign(vec4(gi.getGINode().sample(q).rgb, gi.getAONode().sample(q).r).mul(k)); w.addAssign(k); } return sum.div(w); })();
  const g = convertToTexture(soft) as any; g.setResolutionScale(0.6); const /* fog lies in front of the surface, so light on the surface fades with it */ clear = getViewPosition(uv(), dep.r, uniform(cam.projectionMatrixInverse) as any).z.mul(P.murk).mul(0.85).exp() as any; let lit = col.rgb.mul(mix(float(1), g.a, clear.mul(0.85))).add(alb.rgb.mul(g.rgb).mul(clear)) as any;
  if (wet) {
    const refl = ssr(col as any, dep as any, normal, { roughnessNode: nor.a as any, reflectNonMetals: true, camera: cam } as any) as any; refl.maxDistance.value = 45; refl.thickness.value = 0.6; refl.quality.value = 0.25; refl.resolutionScale = 0.4; refl.maxLuminance.value = 50;
    // what the sky map put there is swapped for what really stands in that direction
    const hit = refl.getBlurredTextureNode(nor.a), v = getViewPosition(uv(), dep.r, uniform(cam.projectionMatrixInverse) as any).normalize().negate(), away = float(1).sub((dot(normal, v) as any).max(0)).max(0) as any, f = away.pow(5).mul(0.97).add(0.03).mul(smoothstep(0.5, 0.12, nor.a)).mul(clear) as any; lit = max(lit.add(hit.rgb.sub(P.sky.mul(hit.a)).mul(f)), lit.mul(0.25));
  }
  const aa = traa(vec4(lit, 1) as any, dep, vel, cam) as any, still = convertToTexture((sharpen as any)(aa, 0.3)) as any;
  // half a frame of movement, like a camera shutter
  const moved = Fn(() => { const c = uv(), d = clamp(vel.sample(c).xy.mul(vec2(0.5, -0.5)).mul(P.shutter), -0.04, 0.04), s = vec3(0).toVar(); (Loop as any)({ start: 0, end: 7, type: 'int', condition: '<' }, ({ i }: any) => { s.addAssign(still.sample(c.add(d.mul(float(i).div(6).sub(0.5)))).rgb); }); return s.div(7); })();
  const shot = convertToTexture(vec4(moved.mul(P.expo), 1)) as any, glow = bloom(convertToTexture(vec4(min(shot.rgb, vec3(5)), 1)) as any, 0.075, 0.55, 1.1), vig = smoothstep(1.05, 0.25, viewportUV.sub(0.5).length()).mul(0.2).add(0.8), sum = shot.rgb.add(glow.rgb).mul(P.wb).mul(vig), sh = (renderOutput as any)(vec4(max(sum, vec3(0)), 1), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb;
  // AgX keeps highlights natural but flat, so add back contrast and colour in display space; less colour in the dark, or shade under a clear sky turns blue
  const l0 = dot(sh, vec3(0.3, 0.55, 0.15)), k0 = sh.sub(0.46).mul(1.22).add(0.455), k = mix(sh.mul(0.84).add(0.004), k0, smoothstep(0.08, 0.42, l0) as any) as any, grey = dot(k, vec3(0.25, 0.6, 0.15)) as any, post = new THREE.RenderPipeline(r, vec4(clamp(mix(vec3(grey), k, mix(float(0.92), P.sat, smoothstep(0.08, 0.45, l0) as any) as any), vec3(0), vec3(1)), 1) as any); post.outputColorTransform = false; (post as any).gi = gi; return post;
}
