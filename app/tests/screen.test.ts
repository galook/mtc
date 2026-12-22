import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { Ghost } from '../src/render/ghost';

vi.mock('../src/render/rig', async () => {
  const { Group, SpotLight } = await import('three/webgpu');
  return { Rig: class { group = new Group(); beam = new SpotLight(); async load() { this.group.name = 'rig'; } setup() {} } };
});

const src = new URL('../src/', import.meta.url), files = (readdirSync(src, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/')), read = (end: string) => files.filter((f) => f.endsWith(end)).map((f) => readFileSync(new URL(f, src), 'utf8')).join('\n');

describe('what is drawn over the ride', () => {
  it('never turns a small part of the page into a layer that covers it', () => {
    // a grip bar once got the class of the layer over the whole picture, and filled the top of the screen with pink at the limit of grip
    const states = new Set([...read('.ts').matchAll(/classList\.(?:toggle|add)\(\s*'([\w-]+)'/g)].map((m) => m[1])), layers = new Set<string>();
    for (const [, selectors, rules] of read('.css').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/position:\s*(absolute|fixed)/.test(rules)) for (const s of selectors.split(',')) { const m = /^\.([\w-]+)$/.exec(s.trim()); if (m) layers.add(m[1]); }
    expect(states.size).toBeGreaterThan(5); expect(layers).toContain('over'); expect([...states].filter((s) => layers.has(s))).toEqual([]);
  });
  it('keeps the mirrors on your own bike when a ghost rides along', async () => {
    const root = new THREE.Group(), ghost = new Ghost(), own = new THREE.Group(); own.name = 'rig'; root.add(ghost.group, own); expect(root.getObjectByName('rig')).toBe(own);
    await ghost.load({} as Parameters<Ghost['load']>[0]); expect(ghost.group.children).toHaveLength(1); expect(root.getObjectByName('rig')).toBe(own);
  });
});
