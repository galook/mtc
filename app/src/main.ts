import '@fontsource/barlow/latin-400.css'; import '@fontsource/barlow/latin-ext-400.css'; import '@fontsource/barlow/latin-500.css'; import '@fontsource/barlow/latin-ext-500.css'; import '@fontsource/barlow-semi-condensed/latin-500.css'; import '@fontsource/barlow-semi-condensed/latin-ext-500.css'; import './style.css';
import * as THREE from 'three/webgpu';
import { h, icon, segmented, shown } from './app/dom';
import { Coach } from './app/coach';
import { Rider, RIDERS } from './app/rider';
import { digit, Keys } from './app/keys';
import { menu, RideScreen } from './app/layout';
import { Panel, type Change } from './app/panel';
import { Building } from './app/building';
import { Picker } from './app/picker';
import { recent } from './app/recent';
import { ResultCard } from './app/result';
import { overRoad } from './app/results';
import { Telemetry, toRun } from './app/telemetry';
import { keepAddress, linkedConditions, readLink, writeBend, writeLink, type Bend, type Linked } from './app/link';
import { paintIn, pickPaint, Share } from './app/share';
import { canDraw, lighten, noGraphics, revive } from './app/support';
import { OURS, told } from './app/told';
import { Touch } from './app/touch';
import { once } from './net';
import { STEPS, type Tell } from './progress';
import { MATERIALS, defaults, type Conditions } from './physics/conditions';
import { Sound } from './audio/sound';
import { files } from './render/assets';
import { Cameras, type CamMode, type Fall } from './render/cameras';
import { Dash } from './render/dash';
import { Effects } from './render/effects';
import { Rain } from './render/rain';
import { PathLine } from './render/pathline';
import { Rig } from './render/rig';
import { Scars } from './render/scars';
import { Shards } from './render/shards';
import { Sharpness } from './render/sharpness';
import { toWorld, View } from './render/view';
import { PIECES, PN, shakeAt } from './ride/wreck';
import type { Hint } from './world/turns';
import { walls } from './world/walls';
import { applyConditions, Simulation, type Mode, type Sample } from './sim';
import { rideThrough } from './ride/ride';
import { Rides } from './ride/rides';
import type { Extent } from './sim';
import { loadPlace, type Place } from './world/place';
import { reversed } from './world/road';

const c: Conditions = defaults(), canvas = h('canvas', { class: 'world', tabIndex: 0, 'aria-label': '3D view of the bend' }), view = new View(canvas), rig = new Rig(), fx = new Effects(); let place: Place | null = null, sim: Simulation | null = null, cams: Cameras | null = null, flip = false, busy = false, ready = false;
const rider = new Rider(); let mode: Mode = rider.now, T = 0, rate = 1, playing = false, live = false, lastFx: THREE.Vector3 | null = null; const scars = new Scars(), shards = new Shards(), calm = matchMedia('(prefers-reduced-motion: reduce)'); let fxT = 0; const rain = new Rain(), path = new PathLine('#f0a04b'), oldPath = new PathLine('#d8d8dc');

// ---- layout
const speedo = h('b'), gear = h('span'), leanT = h('span'), hud = h('div', { class: 'hud' }, h('div', { class: 'big' }, speedo, h('small', {}, 'km/h')), h('div', { class: 'two' }, gear, leanT)), use = [0, 1].map(() => h('i')), grip = h('div', { class: 'grip' }, ...['Front grip', 'Rear grip'].map((t, i) => h('div', {}, h('span', {}, t), h('em', {}, use[i])))); hud.append(grip);
const playB = h('button', { type: 'button', class: 'round', 'aria-label': 'Play', onclick: () => toggle() }), time = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0', 'aria-label': 'Position in the ride' }), clock = h('output');
time.addEventListener('input', () => { if (live) return; playing = false; seek(Number(time.value)); icons(); });
const cam = segmented<CamMode>('Camera', [['chase', 'Behind'], ['rider', 'Helmet'], ['roadside', 'Roadside'], ['drone', 'Above'], ['orbit', 'Free'], ['replay', 'Replay']], 'chase', (v) => setCam(v)), rates = segmented<string>('Playback speed', [['0.25', '¼×'], ['0.5', '½×'], ['1', '1×']], '1', (v) => (rate = Number(v))), who = segmented<Mode>('Who rides', RIDERS, mode, (v) => { rider.choose(v); rideAs(v); begin(); canvas.focus(); }), /** The same choice on the start screen */ first = segmented<Mode>('Who rides', RIDERS, mode, (v) => { rider.choose(v); rideAs(v); }), rideAs = (v: Mode) => { mode = v; who.set(v); first.set(v); };
const hint = h('p', { class: 'hint', hidden: true });
const again = h('button', { type: 'button', class: 'round', 'aria-label': 'Start again', title: 'Start again (R)', onclick: () => begin() }, icon('restart'));
const hideB = h('button', { type: 'button', class: 'round', 'aria-label': 'Hide the controls', title: 'Hide everything but the picture (H)', onclick: () => panels() }, icon('hide'));
const how = segmented<Extent>('How much to ride', [['road', 'Whole road'], ['bend', 'Just the bend']], 'road', (v) => { extent = v; begin(); canvas.focus(); });
/** What is played, and where in it. */
const playline = h('div', { class: 'playline' }, again, playB, time, clock);
/** Everything else in the dock. More choices and buttons (sound, sharing) go in here. Keep it the dock's last child. */
const tools = h('div', { class: 'tools' }, menu('Speed', rates.el, 'speeds'), menu('View', cam.el, 'views', '123456'), menu('Rider', who.el, 'riders'), menu('Ride', how.el, 'extents'), hideB);
/** An extra line at the top of the dock, for example with switches for the rider's own ride. */
const extras = h('div', { class: 'extras slot' });
const dock = h('div', { class: 'dock', role: 'group', 'aria-label': 'Ride controls' }, extras, playline, tools);
/** Room for more under the speed and grip. */
const cues = h('div', { class: 'cues slot' }); hud.append(cues);
const credit = h('p', { class: 'credit' });
const panel = new Panel(c, (w) => changed(w), { map: () => toMap(), flip: () => { flip = !flip; tele.forget(); build(); begin(); }, paint: (x) => { rig.colour(x); shards.paint.set(x); } }), tele = new Telemetry((t) => { if (live) return; playing = false; seek(t); icons(); }), picker = new Picker((la, lo, hint) => open(la, lo, hint), first.el);
const ride = h('div', { class: 'ride', hidden: true }), card = new ResultCard({ again: () => { begin(); canvas.focus(); }, own: () => { if (before) setCam(before); if (cams && cams.mode !== 'chase' && cams.mode !== 'rider') setCam('chase'); rider.choose(rider.own); rideAs(rider.own); begin(); canvas.focus(); }, replay: () => { const v = cams?.mode ?? 'chase'; setCam('replay'); before = v; seek(0); playing = true; icons(); canvas.focus(); } });
const layout = new RideScreen({ ride, canvas, hud, hint, dock, credit, time, settings: panel.el, data: tele, card, toMap: () => toMap(), hide: () => panels() }), stage = layout.el;
const building = new Building(() => leave()); document.body.append(ride, picker.el, building.el);

const coach = new Coach(view, () => { begin(); canvas.focus(); });
coach.mount(stage, dock);

/** Everything a ride needs besides the map. What did not load is tried again with the next bend, what did is not done twice. */
const scenery = once(() => view.init()), models = once(() => rig.load(applyConditions(c)));
const boot = once(async () => { await Promise.all([scenery(), models()]); rig.colour('#a3130f'); shards.paint.set('#a3130f'); view.root.add(rig.group, path.mesh, oldPath.mesh, scars.mesh, shards.mesh); view.scene.add(fx.mesh, rain.mesh); lighten(view); ready = true; view.r.setAnimationLoop(frame); });
let dash: Dash | null = null; /** The view to go back to after the replay from the result card */ let before: CamMode | null = null;
/** Whether the ride on screen goes on by itself. Your own does not while it waits for you. */
const moves = () => playing && !(live && coach.still), fallen = () => live && !!sim && (sim.down || sim.finished);
const icons = () => { const on = moves(); playB.replaceChildren(icon(on ? 'pause' : 'play')); playB.setAttribute('aria-label', on ? 'Pause' : 'Play'); playB.title = `${on ? 'Pause' : 'Play'} (${live ? 'P' : 'Space'})`; playB.disabled = fallen(); time.disabled = live; }, setCam = (v: CamMode) => { before = null; cam.set(v); lines(v !== 'chase' && v !== 'rider'); if (cams) { cams.mode = v; cams.yaw = 0; cams.cut(); if (playing && !busy && sharp.jump(performance.now())) fit(); } }, panels = () => { ride.classList.toggle('bare'); fit(); };
const fit = () => { const b = stage.getBoundingClientRect(); if (b.width > 10) view.size(Math.round(b.width), Math.round(b.height), sharp.now); }, sharp = new Sharpness(Math.min(devicePixelRatio, 1.5), () => devicePixelRatio); new ResizeObserver(() => ready && place && fit()).observe(stage);

/** The graphics are gone for this page. On the map that does not matter until a bend is picked. */
let dark = false; /** Address of the bend being built, unless it came from the address */ let next: string | null = null;
const lost = view.r.onDeviceLost.bind(view.r); view.r.onDeviceLost = (info) => { lost(info); if (dark) return; dark = true; if (busy) { if (next) history.replaceState(history.state, '', `#${next}`); revive(); } else if (!ride.hidden) { address(); revive(); } };

/** The bend being built is no longer wanted. The step under way still ends by itself, because half a world cannot be left standing, and only then another bend can be built: `instead`. */
let leaving = false, instead: (() => void) | null = null, drop = () => {}; const LEFT = Symbol('left');
function leave() { if (!busy) return; instead = null; building.el.hidden = true; if (leaving) return; leaving = true; drop(); ride.hidden = true; picker.open(); home(); }
/** The address of the map. A bend picked there has an entry of its own in the browser's history, so that the Back button returns to the map as well. */
const home = () => { if (history.state?.ride) history.back(); else history.replaceState(null, '', '#'); };

async function open(la: number, lo: number, hint?: Hint, linked?: Linked) {
  if (busy) { if (leaving) { building.start(la, lo, hint); instead = () => open(la, lo, hint, linked); } return; }
  next = linked ? null : `${writeBend({ lat: la, lon: lo, hint })}${mode === 'auto' ? '' : `&who=${mode}`}`; if (next) history.pushState({ ride: true }, '', `#${next}`);
  if (dark) { location.reload(); return; }
  busy = true; const tell = building.start(la, lo, hint), left = new Promise<never>((_, no) => { drop = () => no(LEFT); }), wanted = () => { if (leaving) throw LEFT; };
  // these have been on their way since the page opened, and are there for good once a bend was built
  files.told = () => { let got = 0; for (const f of files.got.values()) got += f; tell('parts', got, Math.max(files.got.size, STEPS.parts.size)); }; files.told();
  try {
    const [p] = await Promise.race([left, Promise.all([loadPlace(la, lo, tell, hint), boot().then(() => tell('parts'))])]); place = p; flip = false; c.surface = p.surface; c.traffic = p.traffic; c.patches = []; tele.forget(); ride.hidden = false; picker.close(); fit(); build(); await view.build(p, worldC(), tell); wanted(); cams = new Cameras(view.cam, (x, y) => view.ground.height(x, y)); cams.inside = walls(p); cams.mode = cam.el.querySelector<HTMLElement>('[aria-checked=true]')!.dataset.v as CamMode;
    bend = { lat: la, lon: lo, hint };
    share.close();
    if (linked) await restore(linked); wanted();
    credit.textContent = p.credit.join(' · '); build(); tell('road'); await begin(); wanted(); tell('ride'); await shown(); await warm(tell); wanted(); tell('sharp'); building.learn(); canvas.focus();
    recent.add(p, la, lo, hint);
  } catch (e) { place = null; if (leaving) playing = live = false; else { console.error(e); picker.open(); picker.say(told(e), true); ride.hidden = true; if (!linked) home(); } }
  busy = false; if (!leaving) building.el.hidden = true; leaving = false; const other = instead; instead = null; if (other) other(); else address();
}

/** Behind the loading card: draws everything once from the saddle, where the mirrors and the dash are seen as well, and then finds out how sharp a picture this graphics card can take. */
async function warm(tell: Tell) {
  if (!cams) return; const v = cams.mode, at = T; cams.mode = 'rider'; seek(at); await coach.ready(sim!); show(0); await view.warm((n, of) => tell('shaders', n, of)); cams.mode = v; seek(at);
  if (v === 'replay') for (let i = 0; i < 100 && !cams.planned; i++) show(0);
  tell('shaders'); await shown();
  for (let i = 0; i < 2; i++) { const ms = await pace(), again = ms > 0 && sharp.measured(ms, performance.now()); fit(); /* also fits the shadows to this view */ if (!again) break; }
  seek(at);
}
/** How long a picture takes at the moment [ms], with two under way so that neither the page nor the graphics card waits for the other. NaN where nobody can tell. */
async function pace(): Promise<number> {
  const draw = () => { view.next(); view.render(); return view.drawn(); }; show(0); for (let i = 0; i < 2; i++) if (!draw()) return NaN;
  const took: number[] = []; let open = draw(), t = 0; for (let i = 0; i < 13; i++) { const next = draw(); await open; const now = performance.now(); if (i > 2) took.push(now - t); t = now; open = next; } await open; return took.sort((a, b) => a - b)[took.length >> 2]; // the quicker ones: other programs hold up a picture now and then
}

// ---- sharing: the address holds the bend and every setting that was changed
let bend: Bend | null = null;
const link = () => (bend && place && !busy && !ride.hidden ? writeLink({ ...bend, c, back: flip, paint: paintIn(panel.el), view: before ?? cams?.mode ?? 'chase', who: mode, extent }, place) : null);
const address = keepAddress(link);
const caption = () => { const k = sim!.corner, a = sim!.samples[between(sim!.samples, T).i]; return { place: place!.name, turn: `${Math.round(k.angle * 57.3)}° ${k.left ? 'left' : 'right'}, ${Math.round(k.radius)} m radius`, speed: a.v * 3.6, lean: a.lean * 57.3, credit: place!.credit.join(' · ') }; };
const share = new Share({ canvas, link, caption, pause: (on) => { if (live && !touch.wait(on) && on) coach.rest(); }, replay: () => { if (live || !sim?.samples.length) return 0; seek(0); playing = true; icons(); return end() / rate; }, playing: () => playing });
dock.lastElementChild!.append(share.button); layout.over.append(share.el); // not in the dock, which fades out while a ride plays
/** Puts back what a link holds, once its road is there. */
async function restore(l: Linked) {
  Object.assign(c, linkedConditions(l, place!)); flip = l.back; rideAs(l.who); extent = l.extent; how.set(extent); setCam(l.view); pickPaint(panel.el, l.paint);
  build(); await view.apply(worldC());
}
// a link pasted into the address of an open page, which may still be busy building another bend
addEventListener('hashchange', () => { const l = readLink(location.hash), go = () => { if (busy) setTimeout(go, 200); else open(l!.lat, l!.lon, l!.hint, l!); }; if (l) go(); else if (busy) leave(); else if (!ride.hidden) toMap(); });

function toMap() { ride.hidden = true; playing = false; live = false; picker.open(place ? [place.frame.lat, place.frame.lon] : undefined); home(); }

/** The road as ridden: patches in the panel are measured from the start of the bend, the physics and the ground use road stations. */
function build() {
  if (!place) return; const road = flip ? reversed(place.road) : place.road, at = flip ? place.road.n - 1 - place.cornerAt : place.cornerAt, ground = view.ground?.base ?? ((x: number, y: number) => place!.dem.height(x, y)); sim = new Simulation(road, ground, { ...c, patches: [] }, at); sim.solids = view.solids; const k = sim.corner, ds = road.ds, rise = (road.z[k.end] - road.z[k.start]) / Math.max(1, (k.end - k.start) * ds);
  panel.bend = () => ({ length: (k.end - k.start) * ds }); panel.place(place, `${Math.round((k.angle * 180) / Math.PI)}° ${k.left ? 'left' : 'right'}, ${Math.round(k.radius)} m radius, ${Math.abs(rise * 100) < 0.5 ? 'level' : `${Math.abs(rise * 100).toFixed(1)}% ${rise > 0 ? 'uphill' : 'downhill'}`}`); panel.refresh(); cams?.place(road, k.start, k.end, view.spots);
}
function patches(world: boolean) { if (!sim || !place) return []; const k = sim.corner, ds = sim.road.ds, L = (sim.road.n - 1) * ds; return c.patches.map((p) => { if (Number.isNaN(p.s)) { p.s = Math.round((k.apex - k.start) * ds); p.d = Math.round(sim!.line.off[k.apex] * 10) / 10; } const s = k.start * ds + p.s; return { ...p, s: world && flip ? L - s : s, d: world && flip ? -p.d : p.d }; }); }
const worldC = (): Conditions => ({ ...c, patches: patches(true) });

let lookT = 0, rideT = 0;
function changed(w: Change) { if (!place || busy) return; if (w === 'look' || w === 'both') { clearTimeout(lookT); lookT = window.setTimeout(() => place && view.apply(worldC()), 90); } if (w === 'ride' || w === 'both') { clearTimeout(rideT); rideT = window.setTimeout(() => begin(true), 60); } if (c.patches.some((p) => Number.isNaN(p.s))) { patches(false); } }

/** Start a ride. The computer's is worked out beside the page and then played, and until it is ready the picture carries on with the old one. Your own is simulated as you go. */
async function begin(keep = false) {
  const S = sim; if (!S) return;
  S.c = { ...c, patches: patches(false) }; S.surface.c = S.c; S.extent = extent; rides.on(S, view.ground); waiting = false;
  if (mode !== 'auto') { rides.drop('ride'); have = ''; live = true; keys.rest(); S.mode = mode; S.reset(); path.clear(); start(0, keep); return; }
  if (live) { live = playing = false; have = ''; }
  const key = JSON.stringify([S.c, extent]); if (key !== have || !S.samples.length) {
    waiting = true; const ask = { c: S.c, extent }, r = await rides.ride('ride', ask).catch((e) => { console.error(e); return rideThrough(S, ask); });
    if (!r || S !== sim || mode !== 'auto') return; // overtaken by a newer change
    waiting = false;
    const at = keep && S.samples.length && T < end() - 0.3 ? T : 0; S.adopt(r); have = key; path.set(S.samples, view.ground.surface, S.road); start(Math.min(at, end()), keep);
  } else { rides.drop('ride'); start(0, keep); }
}
/** `have` tells which ride the samples hold, so starting it again needs no waiting. While `waiting`, the ride on screen is an old one and its end is no result. */
const rides = new Rides(); let extent: Extent = 'road', have = '', waiting = false;
function start(at: number, keep: boolean) {
  if (before) setCam(before); if (!busy && !keep && sharp.jump(performance.now())) fit();
  rig.setup(applyConditions(c)); T = at; fx.clear(); lastFx = null; playing = true; hint.hidden = !live; hint.textContent = mode === 'assist' ? 'The rider balances and follows the road. W throttle, S brake, A and D move across the lane.' : 'Hold A or D to lean into a bend, tap to keep a lean, let go to come upright. Held too long, the tyres let go. Nobody follows the road for you. W throttle, S brake, Space rear brake, Q and E hang off.'; time.max = String(end()); icons(); report(); if (!keep) cams?.cut();
  coach.begin(sim!, mode, place!, flip);
  if (live) hint.hidden = true; // the card before the ride shows the keys
  touch.begin(sim!.input, mode); // after the coach: by touch the hint says how to set off
}
const end = () => sim?.samples.at(-1)?.t ?? 0;
function describe() { const w = c.water ? `${c.water.toFixed(1)} mm water` : 'dry'; return `${c.cornerSpeed ? `${c.cornerSpeed} km/h` : 'rider’s speed'}, ${MATERIALS[c.surface].label.toLowerCase()}, ${w}, tyres ${c.tyreT} °C`; }
function report() {
  if (!sim) return; const run = toRun(sim.samples, sim.corner.start, sim.corner.end, sim.road.ds, sim.outcome, sim.cause, !live || sim.finished, describe());
  if (sim.extent === 'road') run.road = overRoad(run, sim);
  tele.set(run);
}
function seek(t: number) { T = Math.max(0, Math.min(end(), t)); fx.clear(); lastFx = null; cams?.cut(); }
function toggle() { if (live) { if (!touch.wait(playing)) { if (coach.still) coach.go(); else coach.rest(); } icons(); canvas.focus(); return; } if (!playing && T >= end() - 0.02) seek(0); playing = !playing; icons(); }

// ---- input
const keys = new Keys(), typing = (e: Event) => /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range' && (e.target as HTMLInputElement).type !== 'checkbox';
/** Your own ride waits when nobody can be steering it. Riding by touch has its own way to do that. */
const stand = () => { if (live && !document.documentElement.classList.contains('touches')) coach.rest(); };
addEventListener('keydown', (e) => {
  if (busy) { if (e.key === 'Escape') leave(); return; }
  if (ride.hidden || typing(e) || e.metaKey || e.ctrlKey) return; const k = e.key.toLowerCase(), v = (['chase', 'rider', 'roadside', 'drone', 'orbit', 'replay'] as CamMode[])[digit(e) - 1];
  if (e.repeat) { /* a key that is held down says so again and again, and only the first time counts */ } else if (v) setCam(v); else if (k === 'r') begin(); else if (k === 'h') panels(); else if ((k === 'p' || (k === 'escape' && live && (coach.paused || !coach.still) && !panel.el.contains(e.target as Node) && !tele.el.contains(e.target as Node)))) toggle(); else if (k === ' ' && !live && (e.target as HTMLElement).tagName !== 'BUTTON') toggle(); else if (!live) return;
  if (live) { keys.down(e); if ((e.target as HTMLElement) !== canvas) canvas.focus(); } if (k === ' ' || k.startsWith('arrow')) e.preventDefault(); // or the page scrolls
});
addEventListener('keyup', (e) => keys.up(e)); addEventListener('blur', () => { keys.clear(); stand(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); stand(); } });
function read(dt: number) { keys.read(dt, sim!); const I = sim!.input, g = navigator.getGamepads?.().find((x) => x && x.connected); if (g) { const x = g.axes[0] ?? 0, dz = Math.abs(x) < 0.08 ? 0 : (x - Math.sign(x) * 0.08) / 0.92; if (dz || Math.abs(g.axes[0]) > 0.08) I.steer = dz * (0.4 + 0.6 * Math.abs(dz)); I.throttle = Math.max(I.throttle, g.buttons[7]?.value ?? 0); I.brake = Math.max(I.brake, g.buttons[6]?.value ?? 0); I.rear = Math.max(I.rear, g.buttons[0]?.value ?? 0); } }
let drag: [number, number] | null = null; canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); }); canvas.addEventListener('pointerup', () => (drag = null)); canvas.addEventListener('pointermove', (e) => { if (!drag || !cams) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY]; if (cams.mode === 'orbit') { cams.orbit.a -= dx * 0.006; cams.orbit.e = Math.max(-0.05, Math.min(1.4, cams.orbit.e + dy * 0.005)); } else if (cams.mode === 'chase') cams.yaw -= dx * 0.006; });
canvas.addEventListener('wheel', (e) => { if (cams?.mode === 'orbit') { cams.orbit.d = Math.max(2.4, Math.min(40, cams.orbit.d * Math.exp(e.deltaY * 0.001))); e.preventDefault(); } }, { passive: false }); canvas.addEventListener('dblclick', () => { if (cams) { cams.yaw = 0; cams.orbit = { a: 2.4, e: 0.22, d: 5.2 }; } });

/** Holding a ride of your own at its start needs one moment of it to draw. */
const hold = (on: boolean) => { if (on && sim && !sim.samples.length) sim.tick(0.001); playing = !on; icons(); };
const touch = new Touch({ ride, stage, canvas, hint, views: cam.el, settings: panel.el.querySelector('.scroll')!, hold });

// ---- every frame
const P = new Float32Array(16), B = new Float32Array(51), Q = new Float32Array(PIECES.length * PN), W = new THREE.Vector3(); let look = 0;
function between(sm: Sample[], t: number): { i: number; f: number } { let a = 0, b = sm.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (sm[m].t <= t) a = m; else b = m; } return { i: a, f: sm.length < 2 ? 0 : Math.max(0, Math.min(1, (t - sm[a].t) / (sm[a + 1].t - sm[a].t || 1))) }; }
/** Loose parts between two recorded moments. A part counts as off from the first moment it was seen off. */
function bitsAt(a: Sample, b: Sample, f: number) {
  if (!a.bits) return null; const y = b.bits ?? a.bits, x = a.bits; for (let o = 0; o < Q.length; o += PN) { const s = x[o + 3] * y[o + 3] + x[o + 4] * y[o + 4] + x[o + 5] * y[o + 5] + x[o + 6] * y[o + 6] < 0 ? -1 : 1; for (let k = 0; k < 7; k++) Q[o + k] = x[o + k] + (y[o + k] * (k > 2 ? s : 1) - x[o + k]) * f; Q[o + 7] = x[o + 7]; } return Q;
}
const FLANKS = PIECES.flatMap((p, i) => (p.name.startsWith('flank') ? [i] : []));
const sound = new Sound(); dock.lastElementChild!.append(sound.el); if (import.meta.env.DEV) Object.assign(window, { sound });
/** Sound follows the playhead, not the simulation. Called even when nothing is shown, so that it stops too. */
let held = false; // the player is not ready yet, so their ride stands still
const hear = (now: number) => sound.frame(now, ride.hidden || busy || !sim?.samples.length ? null : { take: sim, t: T, rate, playing: playing && !held, ear: view.cam.matrixWorld.elements });
/** Throw up whatever the bike and rider disturb at sample `i`. `v` is the bike's velocity while it is still being ridden. */
function stir(i: number, dt: number, v: THREE.Vector3 | null) {
  const S = sim!, a = S.samples[i], w = windXZ(), q = rig.k.P, split = a.bits && FLANKS.some((k) => a.bits![k * PN + 7]) && a.t > S.crashAt + 0.7, wheel = v && !a.pose[15] ? { x: q[18], y: q[19], z: q[20] - 0.3, vx: v.x, vy: v.y, loose: !S.surface.onRoad(q[18], q[19]) || c.surface === 'gravel' } : null; // the coolers sit behind the side panels
  fx.update(dt, { rubs: a.rubs, knocks: S.wreck?.bursts.filter((b) => b.t > fxT && b.t <= a.t) ?? [], wet: Math.min(1, c.water / 0.6), wind: { x: w.x, y: -w.z }, wheel, steam: split ? { x: a.pose[0], y: a.pose[1], z: a.pose[2] } : null, ground: [0.5, 0.46, 0.38] }); fxT = a.t;
}
function show(dt: number) {
  const S = sim!, sm = S.samples; if (!sm.length || !cams) return; const { i, f } = between(sm, T), a = sm[i], b = sm[Math.min(sm.length - 1, i + 1)], sg = a.pose[3] * b.pose[3] + a.pose[4] * b.pose[4] + a.pose[5] * b.pose[5] + a.pose[6] * b.pose[6] < 0 ? -1 : 1, mix = (x: number, y: number) => x + (y - x) * f; for (let k = 0; k < 16; k++) P[k] = mix(a.pose[k], b.pose[k] * (k > 2 && k < 7 ? sg : 1)); let body: Float32Array | null = null; if (b.body) { const from = a.body ?? b.body; for (let k = 0; k < 51; k++) B[k] = mix(from[k], b.body[k]); body = B; }
  cams.film(S, T, live, calm.matches);
  if (cams.mode === 'replay') lines(false);
  (dash ??= new Dash(rig)).update(/rider|helmet/.test(cams.showing), a.v, a.rpm, a.gear, view.air.night, rig.glow);
  // look towards the road a second or so ahead
  const r = S.road, ahead = Math.max(1, Math.min(r.n - 2, Math.round((a.s + 6 + a.v * 1.1) / r.ds))), yaw = Math.atan2(2 * (P[3] * P[6] + P[4] * P[5]), 1 - 2 * (P[5] * P[5] + P[6] * P[6])), to = Math.atan2(r.y[ahead] - P[1], r.x[ahead] - P[0]), dl = Math.max(-0.75, Math.min(0.75, Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)))); look += (dl - look) * (lastFx ? 1 - Math.exp(-dt * 5) : 1);
  path.bright(0.75 / view.air.exposure); oldPath.bright(0.75 / view.air.exposure); rig.beamPower = (30000 * view.air.night ** 2) / view.air.exposure; rig.glow = Math.min(1, 1.6 / view.air.exposure); rig.wet.value = Math.min(1, c.water / 0.35); rig.set(P, body, look, a.brk, view.air.dark, bitsAt(a, b, f)); const h = b.t - a.t || 1, fall: Fall | null = a.pose[15] ? { t: T, vx: (b.pose[0] - a.pose[0]) / h, vy: (b.pose[1] - a.pose[1]) / h, shake: calm.matches ? 0 : shakeAt(S.wreck?.bursts ?? [], T), rider: body ? { x: B[0], y: B[1], z: B[2] } : null } : null; cams.update(rig, a.v, dt, fall); shards.update(S.wreck?.shards ?? null, T); scars.update(sm, T, (x, y) => view.ground.height(x, y), Math.min(1, c.water / 0.35)); rain.update(playing ? dt * rate : 0, view.cam.position, Math.max(0, Math.min(1, (c.water - 0.25) / 1.2)), windXZ(), 0.42 / view.air.exposure); view.follow(toWorld(rig.at.x, rig.at.y, rig.at.z, W)); const at = rig.at;
  fx.glow = 1 / view.air.exposure; fx.light = fx.glow * (0.52 - 0.47 * view.air.night);
  if (!lastFx) { fxT = sm[Math.max(0, i - 90)].t; if (a.pose[15]) for (let k = Math.max(0, i - 90); k <= i; k++) stir(k, 1 / 60, null); } // jumped into a crash: catch up on what is still in the air
  else if (playing && dt > 0) stir(i, dt * rate, at.clone().sub(lastFx).divideScalar(dt * rate));
  lastFx = at.clone();
  if (live && S.down) { const say = T > S.crashAt + 1.2 && !document.documentElement.classList.contains('touches'); if (hint.hidden === say) { hint.textContent = 'R starts again. Or wait for the result.'; hint.hidden = !say; } } else if (live && !hint.hidden && S.outcome !== 'riding') hint.hidden = true;
  touch.frame(live && !S.down);
  speedo.textContent = String(Math.round(a.v * 3.6)); gear.textContent = `Gear ${a.gear}`; const ld = Math.round(Math.abs(a.lean) * 57.3); leanT.textContent = ld < 2 ? 'Upright' : ld > 80 ? 'Down' : `${ld}° ${a.lean > 0 ? 'right' : 'left'}`; [a.useF, a.useR].forEach((u, k) => { use[k].style.transform = `scaleX(${Math.min(1, u)})`; use[k].classList.toggle('spent', u > 0.95); }); tele.play(a.s - S.corner.start * r.ds); if (!time.matches(':active')) time.value = String(T); time.style.setProperty('--f', `${(T / Math.max(0.1, end())) * 100}%`); clock.textContent = `${T.toFixed(1)} s`;
}
const windXZ = () => { const a = (c.windFrom * Math.PI) / 180, w = c.windSpeed / 3.6; return { x: -Math.sin(a) * w, z: Math.cos(a) * w }; };
/** The ridden line is a study aid: shown from outside, hidden when you ride along. */
const lines = (on: boolean) => { path.show = oldPath.show = on; path.mesh.visible = on && path.ready; oldPath.mesh.visible = on && oldPath.ready; };
let last = 0, rep = 0, /** What the play button shows, and whether the settings were open, one picture ago */ shownAs = '', setting = false;
function frame(now: number) {
  hear(now);
  const raw = (now - last) / 1000, dt = Math.min(0.06, raw); last = now; if (ride.hidden || !place || busy || !sim) return;
  const set = ride.classList.contains('open-left'); if (set && !setting) stand(); setting = set; // the bike does not ride on while its settings are being read
  held = live && coach.wait(dt); const was = playing, state = `${moves()} ${fallen()}`; if (state !== shownAs) { shownAs = state; icons(); }
  if (held) playing = false;
  if (playing) { if (live) { read(dt); if (!sim.finished || T < doneAt()) { sim.advance(dt * rate); T = Math.max(0, sim.clock - 0.0177); /* a sample and a millisecond back, where everything is recorded already */ time.max = String(end()); } else { live = false; playing = false; hint.hidden = true; path.set(sim.samples, view.ground.surface, sim.road); icons(); report(); } if ((rep += dt) > 0.25) { rep = 0; report(); } } else { T += dt * rate; if (T >= end()) { T = end(); playing = false; icons(); } } }
  if (held) playing = was;
  coach.frame(T, dt, live, rate);
  show(dt); view.render(dt * 1000);
  share.frame();
  recent.pass(canvas, rig.at);
  layout.update({ playing: playing && !held, live: live || waiting, mine: mode !== 'auto', t: T, sim });
  path.upTo(layout.shown);
  view.aside(...layout.middle(calm.matches));
  // trade sharpness for smoothness when the machine cannot keep up
  if (raw < 0.12 && !document.hidden && sharp.drawn(raw * 1000, now)) fit();
}
const doneAt = () => { if (sim!.down) return sim!.settledAt < 0 ? Infinity : sim!.settledAt; if (sim!.finished) fin ||= sim!.time; else fin = 0; return fin + Math.min(1.8, sim!.tail); }; let fin = 0;
if (!canDraw()) noGraphics();
view.r.init().catch(noGraphics);
// what did not load gets another chance with the first bend, so that is not worth a word yet
boot().catch((e) => { console.error(e); if (!OURS.has((e as Error)?.message)) picker.say('This browser cannot start 3D graphics (it needs WebGPU or WebGL 2).', true); });
const linked = readLink(location.hash); if (linked) open(linked.lat, linked.lon, linked.hint, linked); else picker.open();
if (import.meta.env.DEV) Object.assign(window as any, { app: { view, picker, rig, c, tele, panel, setCam, begin, changed, seek, open, layout, get sim() { return sim; }, get T() { return T; }, get dpr() { return sharp.now; }, pause: () => { playing = false; icons(); }, play: () => { playing = true; icons(); }, build, coach, keep: () => (tele as any).keep.click(), mode: (m: Mode) => { rideAs(m); begin(); }, frame: () => { show(1 / 60); view.render(); }, /** Saves the ride on screen for tools/blender/film.py, for example app.film({ name: 'furka', from: 2, to: 8 }) */ film: async (o?: import('./render/film').FilmOptions) => { const was = playing; view.r.setAnimationLoop(null); cams?.cut(); try { return await (await import('./render/film')).film({ view, rig: rig.group, conditions: c, end: end(), at: (t, dt) => { playing = true; T = t; show(dt); } }, o); } finally { playing = was; view.r.setAnimationLoop(frame); } } } });
