/** Runs in the page: rides one bend to its middle and photographs it from the best spot around. */
export async function photograph(lat: number, lon: number, w: number, h: number) {
  const app = (window as any).app, view = app.view, busy = () => !(document.querySelector('.loading') as HTMLElement).hidden, bad = () => document.querySelector('.note.bad')?.textContent, rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
  while (busy()) await rest(50); /* the bend in the page's address comes first */ if (!location.hash.startsWith(`#${lat.toFixed(5)},${lon.toFixed(5)}`) || !app.sim) await app.open(lat, lon);
  for (let i = 0; i < 600 && app.sim && !app.sim.samples.length && !bad(); i++) await rest(50); // the ride may be worked out in the background
  await view.whole; /* the trees on the slopes come last */ const sim = app.sim; if (bad() || !sim?.samples.length) throw new Error(bad() ?? 'The bend was not built'); view.r.setAnimationLoop(null); app.pause();
  const r = sim.road, c = sim.corner, ds = r.ds, mid = c.start + (c.end - c.start) * 0.45, at = sim.samples.reduce((a: any, b: any) => (Math.abs(b.s - mid * ds) < Math.abs(a.s - mid * ds) ? b : a));
  app.seek(at.t); view.size(w * 2, h * 2, 1); app.frame();
  const [bx, by, bz] = at.pose, height = (x: number, y: number) => view.ground.height(x, y), dem = view.place.dem, sun = view.air.dir, trees = view.spots, i0 = Math.round(mid), hdg = r.hdg[i0], FOV = 40, rad = Math.PI / 180, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  // signs and posts: small things of which there are only a few
  const things: { x: number; y: number; r: number }[] = []; view.root.traverse((o: any) => { if (!o.isInstancedMesh || o.count > 200) return; o.geometry.computeBoundingSphere(); const m = o.instanceMatrix.array, s = o.geometry.boundingSphere.radius; for (let k = 0; k < o.count; k++) { const x = m[k * 16 + 12], y = m[k * 16 + 13]; if (s < 2 && Math.hypot(x - bx, y - by) < 25) things.push({ x, y, r: s }); } });
  const clear = (x: number, y: number, z: number, X: number, Y: number, Z: number) => {
    const L = Math.hypot(X - x, Y - y); for (let q = 1; q < 16; q++) { const f = q / 16; if (height(x + (X - x) * f, y + (Y - y) * f) > z + (Z - z) * f - 0.1) return false; }
    return !trees.some((t: any) => { const f = ((t.x - x) * (X - x) + (t.y - y) * (Y - y)) / (L * L); if (f < -0.05 || f > 0.97) return false; return Math.hypot(x + (X - x) * f - t.x, y + (Y - y) * f - t.y) < t.r + 0.25 && z + (Z - z) * f < height(t.x, t.y) + t.h; });
  };
  const side = c.left ? 1 : -1, in8 = Math.min(8, c.radius) * side, cx = r.x[i0] - Math.sin(hdg) * in8, cy = r.y[i0] + Math.cos(hdg) * in8, road = Array.from({ length: 15 }, (_, i) => Math.round(c.start - 18 + ((c.end - c.start + 36) * i) / 14)).filter((i) => i > 0 && i < r.n), half = Math.atan(Math.tan((FOV / 2) * rad) * (w / h));
  let best: any = null;
  for (let a = 0; a < 36; a++) for (const d of [7, 9, 11.5, 15]) for (const up of [1.6, 2.6, 4, 6]) {
    const A = a * 10 * rad, x = bx + Math.cos(A) * d, y = by + Math.sin(A) * d, z = Math.max(bz + up - 0.6, height(x, y) + 1.2); if (z > bz + 9 || trees.some((t: any) => Math.hypot(t.x - x, t.y - y) < t.r + 1) || !clear(x, y, z, bx, by, bz + 0.2)) continue;
    // look a little past the bike towards the middle of the turn, so the road's sweep is in the picture
    const tx = bx + (cx - bx) * 0.35, ty = by + (cy - by) * 0.35, tz = bz + 0.5, yaw = Math.atan2(ty - y, tx - x), pitch = Math.atan2(tz - z, Math.hypot(tx - x, ty - y));
    let seen = 0; for (const i of road) { const l = Math.hypot(r.x[i] - x, r.y[i] - y); if (l > 2.5 && Math.abs(wrap(Math.atan2(r.y[i] - y, r.x[i] - x) - yaw)) < half && Math.abs(Math.atan2(r.z[i] - z, l) - pitch) < 0.35 && clear(x, y, z, r.x[i], r.y[i], r.z[i] + 0.3)) seen++; }
    // how the land stands against the sky behind the bend: mountains far away are good, a wall close by is not
    let sky = 0, far = 0; for (const o of [-0.8, -0.4, 0, 0.4, 0.8]) { let top = -1, reach = 0; for (const l of [25, 60, 140, 300, 700, 1500, 3000, 6000, 11000]) { const e = Math.atan2(dem.height(x + Math.cos(yaw + o * half) * l, y + Math.sin(yaw + o * half) * l) - z, l); if (e > top) { top = e; reach = l; } } sky += top < pitch + (FOV / 2) * rad - 0.05 ? (top > 0.03 ? 1 : 0.6) : 0; far += Math.min(1, reach / 1500); }
    let mess = 0; for (const t of things) { const l = Math.hypot(t.x - x, t.y - y), o = Math.abs(wrap(Math.atan2(t.y - y, t.x - x) - yaw)); if (l < 1.2 || (l < 5 && o < half + 0.12) || (l < d && o * l < 1.1)) mess += Math.min(1, t.r * 1.4); }
    // towards the sun it is dark, and a bike coming at the camera from the side shows its lean
    const lit = Math.cos(yaw - Math.atan2(-sun.z, sun.x)), face = Math.cos(yaw - hdg), score = (seen / road.length) * 3 + (sky / 5) * 1.6 + (far / 5) * 1.6 - mess - Math.max(0, lit) * 1.1 - Math.abs(face + 0.7) * 1.7 - Math.abs(d - 9) * 0.06 - Math.abs(z - bz - 2.2) * 0.12; if (!best || score > best.score) best = { score, x, y, z, tx, ty, tz, d, up, seen: seen / road.length };
  }
  if (!best) throw new Error('There is no clear spot to photograph it from'); const cam = view.cam; cam.fov = FOV; cam.clearViewOffset(); cam.updateProjectionMatrix(); cam.up.set(0, 1, 0); cam.position.set(best.x, best.z, -best.y); cam.lookAt(best.tx, best.tz, -best.ty);
  const o = document.createElement('canvas'), N = 32; o.width = w; o.height = h; const g = o.getContext('2d')!; g.imageSmoothingQuality = 'high';
  for (let i = 1; i <= N; i++) { await new Promise(requestAnimationFrame); view.render(); if (i === N) g.drawImage(view.canvas, 0, 0, w, h); } // the light settles over several frames
  return { url: o.toDataURL('image/webp', 0.8), credit: view.place.credit as string[], how: `${best.d} m away and ${best.up} m up, sees ${Math.round(best.seen * 100)}% of the turn` };
}
