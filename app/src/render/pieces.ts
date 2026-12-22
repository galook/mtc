import * as THREE from 'three/webgpu';

type V3 = [number, number, number];
/** Which bits of the model belong to each part that can snap off: every connected bit of that mesh lying inside the box. Left side; the right one is mirrored. */
const SIDES: Record<string, [string, V3, V3][]> = {
  mirror: [['steer_mirror', [1.06, 0.34, 1.21], [1.13, 0.5, 1.34]], ['steer_plastic', [1.06, 0.27, 1.115], [1.13, 0.5, 1.34]]],
  lever: [['steer_alu', [1.07, 0.29, 1.08], [1.15, 0.45, 1.14]]],
  blinker: [['main_amber', [1.2, 0.2, 0.85], [1.27, 0.27, 0.9]], ['main_plastic', [1.21, 0.15, 0.86], [1.25, 0.23, 0.9]]],
  panel: [['main_paint', [0.63, 0.05, 0.8], [1.32, 0.26, 1.03]]],
  flank: [['main_silver', [0.63, 0.07, 0.71], [1.32, 0.26, 0.92]]],
};
const MIDDLE: Record<string, [string, V3, V3][]> = {
  screen: [['main_screen', [1.16, -0.17, 1], [1.41, 0.17, 1.39]]],
  beak: [['main_paint', [1.27, -0.13, 0.79], [1.74, 0.13, 0.95]], ['main_plastic', [1.25, -0.13, 0.78], [1.69, 0.13, 0.9]]],
  plate: [['main_plate', [-0.53, -0.11, 0.52], [-0.43, 0.11, 0.68]], ['main_plastic', [-0.5, -0.08, 0.53], [-0.25, 0.08, 0.83]]],
  fender: [['fork_plastic', [1.2, -0.08, 0.46], [1.83, 0.08, 0.69]]],
};

/** Splits a mesh into its connected bits. Points at the same place count as joined, because hard edges store them twice. */
function bits(geo: THREE.BufferGeometry): { tris: number[]; lo: V3; hi: V3 }[] {
  const P = geo.attributes.position, I = geo.index!, seen = new Map<string, number>(), up: number[] = [], at = new Int32Array(P.count); for (let i = 0; i < P.count; i++) { const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`; let q = seen.get(k); if (q === undefined) { seen.set(k, (q = up.length)); up.push(q); } at[i] = q; }
  const top = (x: number) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; }; for (let t = 0; t < I.count; t += 3) { const a = top(at[I.getX(t)]); up[top(at[I.getX(t + 1)])] = a; up[top(at[I.getX(t + 2)])] = a; }
  const out = new Map<number, { tris: number[]; lo: V3; hi: V3 }>(); for (let t = 0; t < I.count; t += 3) { const r = top(at[I.getX(t)]); let b = out.get(r); if (!b) out.set(r, (b = { tris: [], lo: [9, 9, 9], hi: [-9, -9, -9] })); for (let k = 0; k < 3; k++) { const v = I.getX(t + k), x = [P.getX(v), P.getY(v), P.getZ(v)]; b.tris.push(v); for (let d = 0; d < 3; d++) { b.lo[d] = Math.min(b.lo[d], x[d]); b.hi[d] = Math.max(b.hi[d], x[d]); } } }
  return [...out.values()];
}

/** Takes the breakable parts out of the bike's meshes. Each comes back as its own group, still drawn in the bike's nominal frame, with the name of the moving part that carries it. */
export function breakable(find: (name: string) => THREE.Mesh | undefined): Map<string, { host: string; group: THREE.Group }> {
  const want: [string, string, V3, V3][] = [];
  for (const [n, l] of Object.entries(SIDES)) for (const [m, a, b] of l) want.push([n + 'L', m, a, b], [n + 'R', m, [a[0], -b[1], a[2]], [b[0], -a[1], b[2]]]);
  for (const [n, l] of Object.entries(MIDDLE)) for (const [m, a, b] of l) want.push([n, m, a, b]);
  const out = new Map<string, { host: string; group: THREE.Group }>();
  for (const name of new Set(want.map((w) => w[1]))) {
    const mesh = find(name); if (!mesh?.geometry.index) continue; const g = mesh.geometry, keep: number[] = [], took = new Map<string, number[]>();
    for (const b of bits(g)) { const w = want.find((q) => q[1] === name && b.lo.every((v, d) => v >= q[2][d]) && b.hi.every((v, d) => v <= q[3][d])); if (w) { const t = took.get(w[0]) ?? []; for (const v of b.tris) t.push(v); took.set(w[0], t); } else for (const v of b.tris) keep.push(v); }
    for (const [n, t] of took) { let o = out.get(n); if (!o) { o = { host: name.split('_')[0], group: new THREE.Group() }; o.group.name = n; o.group.matrixAutoUpdate = false; out.set(n, o); } const p = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) p.setAttribute(k, a); p.setIndex(t); o.group.add(new THREE.Mesh(p, mesh.material)); }
    if (took.size) { if (keep.length) { g.setIndex(keep); } else mesh.visible = false; }
  }
  return out;
}
