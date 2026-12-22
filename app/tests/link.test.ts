import { describe, expect, it } from 'vitest';
import { linkedConditions, readLink, writeLink, type FromMap, type Ride } from '../src/app/link';
import { defaults, type Conditions } from '../src/physics/conditions';

const MAP: FromMap = { surface: 'sma', traffic: 'right' };
const ride = (o: Partial<Omit<Ride, 'c'>> = {}, c: Partial<Conditions> = {}, map = MAP): Ride => ({ lat: 46.56275, lon: 8.36859, c: { ...defaults(), ...map, ...c }, back: false, paint: 'Red', view: 'chase', who: 'auto', extent: 'road', ...o });
/** Out to a link and back in, as someone opening it would see it. */
const round = (r: Ride, map = MAP) => { const l = readLink(`#${writeLink(r, map)}`)!; return { ...l, c: linkedConditions(l, map) }; };

describe('links out and back', () => {
  it('says nothing but the bend when nothing was changed', () => { expect(writeLink(ride(), MAP)).toBe('46.56275,8.36859'); });
  it('stays short and readable', () => { expect(writeLink(ride({ view: 'rider' }, { water: 0.8, airT: 7 }), MAP)).toBe('46.56275,8.36859&rain=0.8&air=7&view=rider'); });
  it('brings back every setting', () => {
    const c: Conditions = {
      surface: 'concrete', water: 1.3, roughness: 2.4, bankScale: -0.6, airT: -3, roadT: 2, windSpeed: 61, windFrom: 135, gust: 0.65, fog: 0.45, hour: 20.1, month: 11, tyreT: 12, pressure: 1.9, wear: 0.85, tyreKind: 'touring',
      riderMass: 104, luggage: 37, hang: 0.17, abs: false, tc: false, cornerSpeed: 58, maxLean: 41, traffic: 'left', patches: [{ s: 14, d: -1.2, length: 5, width: 2, material: 'gravel' }, { s: -8, d: 0.4, length: 3.5, width: 1.4, material: 'oil' }],
    };
    // so that a setting added later cannot be forgotten in here
    for (const [k, v] of Object.entries(defaults())) expect(c[k as keyof Conditions], k).not.toEqual(v);
    const r = ride({ back: true, paint: 'Blue', view: 'orbit', who: 'raw', extent: 'bend' }, c), b = round(r); expect(b).toMatchObject({ back: true, paint: 'Blue', view: 'orbit', who: 'raw', extent: 'bend' }); expect(b.c).toEqual(c); expect(writeLink(r, MAP).length).toBeLessThan(400);
  });
  it('keeps the turn picked on the map', () => { const b = round(ride({ hint: { from: 0.2, to: -2.95 } })); expect(b.hint!.from).toBeCloseTo(0.2, 1); expect(b.hint!.to).toBeCloseTo(-2.95, 1); expect(round(ride()).hint).toBeUndefined(); });
  it('gives the same link again after a round trip', () => { const r = ride({ hint: { from: 1.234, to: 2.5 }, who: 'assist' }, { hour: 16.75, patches: [{ s: 3, d: 0, length: 3, width: 1.4, material: 'sett' }] }), a = writeLink(r, MAP), l = readLink(a)!; expect(writeLink({ ...l, c: linkedConditions(l, MAP) }, MAP)).toBe(a); });
  it('leaves the surface to the map unless it was changed', () => {
    const cobbles: FromMap = { surface: 'sett', traffic: 'left' }; expect(writeLink(ride({}, {}, cobbles), cobbles)).toBe('46.56275,8.36859'); expect(round(ride({}, {}, cobbles), cobbles).c).toMatchObject(cobbles);
    // asphalt is the usual default, but not on this road, so it has to be in the link
    expect(round(ride({}, { surface: 'sma' }, cobbles), cobbles).c.surface).toBe('sma');
  });
  it('takes nothing but the conditions from a place, so that they can be sent to the worker', () => { const place = { ...MAP, name: 'Furka Pass', dem: { height: () => 0 } }, c = linkedConditions(readLink('#46.56275,8.36859&rain=0.8')!, place); expect(Object.keys(c).sort()).toEqual(Object.keys(defaults()).sort()); expect(() => structuredClone(c)).not.toThrow(); });
  it('waits for a new patch to get its place', () => { expect(writeLink(ride({}, { patches: [{ s: NaN, d: 0, length: 3, width: 1, material: 'oil' }] }), MAP)).toBe('46.56275,8.36859'); });
});

describe('links from elsewhere', () => {
  it('opens links from before settings were in them', () => {
    expect(readLink('#46.56275,8.36859')).toMatchObject({ lat: 46.56275, lon: 8.36859, c: {}, view: 'chase', who: 'auto', extent: 'road', paint: 'Red', back: false });
    const l = readLink('#50.11468,17.14512,12,-170')!; expect(l.hint!.from * 57.2958).toBeCloseTo(12, 3); expect(l.hint!.to * 57.2958).toBeCloseTo(-170, 3);
  });
  it.each(['', '#', '#46.5', '#46.5,', '#,8.3', '#abc,def', '#NaN,NaN', '#Infinity,8', '#1e1,8', '#91,8', '#0x10,8', '#%E0%A4%A', '#&rain=2', '#<script>'])('finds no bend in %j', (h) => { expect(readLink(h)).toBeNull(); });
  it('holds numbers inside their limits', () => { expect(readLink('#46.5,8.3&rain=999&air=-400&bar=0&month=99&speed=3&lean=-10')!.c).toEqual({ water: 5, airT: -5, pressure: 1.2, month: 12, cornerSpeed: 15, maxLean: 15 }); });
  it('leaves out what makes no sense', () => {
    const l = readLink('#46.5,8.3,x,9&rain=lots&air=&month=1e3&hour=NaN&on=lava&on=constructor&rubber=__proto__&side=up&abs=2&tc=yes&view=toString&who=nobody&ride=half&paint=pink&unknown=1&put=lava,1,1,1,1&put=oil,1,1&put=oil,a,0,1,1')!;
    expect(l).toEqual({ lat: 46.5, lon: 8.3, hint: undefined, c: {}, back: false, paint: 'Red', view: 'chase', who: 'auto', extent: 'road' });
  });
  it('takes six patches at most', () => { expect(readLink(`#46.5,8.3${'&put=oil,1,0,3,1'.repeat(40)}`)!.c.patches).toHaveLength(6); });
  it('survives what other apps do to links', () => { const want = { lat: 46.5, lon: 8.3, c: { water: 0.8 } }; for (const h of ['#46.5%2C8.3%26rain%3D0.8', '#46.5,8.3&rain=0.8.', '#46.5,8.3&rain=0.8)', '46.5,8.3&rain=0.8']) expect(readLink(h)).toMatchObject(want); });
});
