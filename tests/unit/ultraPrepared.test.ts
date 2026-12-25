import { readFileSync } from 'node:fs';
import { Color, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { archetypeIndex, BODIES, CUT } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

/** kroky, které někdo spočítal najednou, a kroky po kouscích */
const steps = vi.hoisted(() => ({ atOnce: 0, paced: 0 }));
vi.mock('../../src/people/ultra/ultraPace', async (original) => {
  const real = await original<typeof import('../../src/people/ultra/ultraPace')>();
  const count = function* <T>(g: Generator<void, T>, way: 'atOnce' | 'paced'): Generator<void, T> { for (;;) { const r = g.next(); if (r.done) return r.value; steps[way]++; yield; } };
  return { ...real, atOnce: <T>(g: Generator<void, T>) => real.atOnce(count(g, 'atOnce')), paced: <T>(g: Generator<void, T>, ...rest: [number?, (() => boolean)?]) => real.paced(count(g, 'paced'), ...rest) };
});
vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

it.each([['rolák pod bundou a batoh', null], ['rolák pod bundou, šála a batoh', 0x884422]] as const)('dlouhé vlasy, %s: všechno se připraví po kouscích, najednou se nepočítá nic', async (_, scarf) => {
  const body = BODIES.findIndex((b) => b.id === 'woman'), dims = bodyDims(body), a = generatePerson(3, { temp: 4 });
  steps.atOnce = steps.paced = 0;
  const wear = { ...a.wear!, head: null, costume: undefined, tank: false, bag: 'backpack' as const, scarf, under: { ...a.wear!.under, kind: 'turtleneck' as const } };
  const f = (await UltraFigure.create({ arch: archetypeIndex(body, CUT.JACKET), hair: 'long', palette: a.palette, swim: false, wear, gear: {} }, makeBones(dims), a.palette.map((c) => new Color(c)), dims, () => true))!;
  for (const name of ['ultra-hair-long', 'ultra-wear-rollneck']) expect(f.group.getObjectByName(name), name).toBeTruthy();
  expect(steps.paced).toBeGreaterThan(50);
  expect(steps.atOnce).toBe(0);
  f.dispose();
}, 30000);
