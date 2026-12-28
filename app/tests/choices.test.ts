import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sceneOf } from '../src/app/panel';
import { Rider } from '../src/app/rider';
import { defaults } from '../src/physics/conditions';

describe('who rides', () => {
  const kept = new Map<string, string>();
  beforeEach(() => { kept.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) }); });
  it('is the computer at first, and the user with help when they take over', () => { const r = new Rider(); expect([r.now, r.own]).toEqual(['auto', 'assist']); });
  it('is kept, and so is how the user rides while the computer has a turn', () => { new Rider().choose('raw'); expect(new Rider().now).toBe('raw'); new Rider().choose('auto'); const r = new Rider(); expect([r.now, r.own]).toEqual(['auto', 'raw']); });
  it('starts afresh when what was kept is damaged or cannot be read', () => {
    for (const bad of ['{', 'null', '7', '{"now":"ghost","own":"auto"}']) { kept.set('turn-sim.rider', bad); const r = new Rider(); expect([r.now, r.own], bad).toEqual(['auto', 'assist']); }
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } }); const r = new Rider(); r.choose('raw'); expect(r.now).toBe('raw');
  });
});
describe('the scene that is marked in the settings', () => {
  it('is the dry summer day at first, whatever the road is', () => { expect(sceneOf(defaults())).toBe('Dry summer day'); expect(sceneOf({ ...defaults(), surface: 'sett', traffic: 'left', cornerSpeed: 40, bankScale: 2, patches: [{ s: 1, d: 0, length: 3, width: 1, material: 'oil' }] })).toBe('Dry summer day'); });
  it('is the one that was chosen, until one of its numbers changes', () => { const storm = { ...defaults(), windSpeed: 75, gust: 0.7 }; expect(sceneOf(storm)).toBe('Storm wind'); expect(sceneOf({ ...storm, windSpeed: 74 })).toBeNull(); expect(sceneOf({ ...storm, abs: false })).toBeNull(); });
});
