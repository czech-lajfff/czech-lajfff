import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type BufferGeometry, type SkinnedMesh, Texture } from 'three';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import { ARCHETYPES } from '../../src/people/archetypes';
import { generatePerson, type PersonLook } from '../../src/people/generator';
import { PART } from '../../src/people/rig';
import { loadUltraBody } from '../../src/people/ultra/ultraAssets';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { ultraOutfit } from '../../src/people/ultra/ultraLook';
import { mergeParts } from '../../src/people/ultra/ultraMerge';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { Color } from 'three';

vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

const corners = (g: BufferGeometry, from = 0, to = g.getIndex()!.count): number[][] => Array.from({ length: to - from }, (_, k) => {
  const i = g.getIndex()!.getX(k + from);
  return ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].flatMap((n) => { const a = g.getAttribute(n); return Array.from({ length: a.itemSize }, (_, c) => a.getComponent(i, c)); });
});

preparedTest('spojená síť má tytéž trojúhelníky, váhy i výrazy jako díly a u každého vrcholu číslo dílu', 1, async function* () {
  const body = await loadUltraBody('woman');
  yield;
  for (const [names, part] of [[['eyes', 'brows', 'lashes'], []], [['jeans', 'shoes'], []], [['scarf', 'cap'], [undefined, PART.HAIR]]] as [string[], (number | undefined)[]][]) {
    const list = names.map((n) => body.parts.get(n)!.geometry), g = mergeParts(list, part), meta = g.getAttribute('aMeta');
    expect(mergeParts(list, part)).toBe(g);
    let at = 0, base = 0;
    list.forEach((src, n) => {
      const count = src.getIndex()!.count;
      expect(corners(g, at, at + count)).toEqual(corners(src));
      for (let i = 0; i < src.getAttribute('position').count; i++) {
        if (meta.getW(base + i) !== n || meta.getX(base + i) !== (part[n] ?? src.getAttribute('aMeta').getX(i))) throw new Error(`${names[n]} ${i}`);
        for (let m = 0; m < (g.morphAttributes.position?.length ?? 0); m++) if (g.morphAttributes.position![m].getY(base + i) !== (src.morphAttributes.position?.[m].getY(i) ?? 0)) throw new Error(`výraz ${names[n]} ${i}`);
      }
      at += count; base += src.getAttribute('position').count;
    });
    expect(g.getIndex()!.count).toBe(at);
  }
});

// Prvních dvanáct lidí s dlouhými nohavicemi a všichni mezi nimi. Každý test načítá jen jedno tělo: první načtení je
// nejdražší a všechna těla v jednom testu na pomalém stroji CI přesáhla mez 5 s.
const crowd = new Map<string, { seed: number; look: PersonLook; jeans: boolean }[]>();
for (let seed = 1, jeans = 0; jeans < 12; seed++) {
  const look = generatePerson(seed, { temp: -2, month: 12 }), outfit = ultraOutfit(look.arch, undefined, look.palette, false, look.wear);
  const person = { seed, look, jeans: outfit.garments.includes('jeans') };
  if (person.jeans) jeans++;
  crowd.set(outfit.body, [...crowd.get(outfit.body) ?? [], person]);
}

for (const [body, people] of crowd) preparedTest(`oblečený člověk má nejvýš osm dílů a žádné zvlášť kreslené obočí ani boty pod nohavicemi: ${body}`, 1, async function* () {
  for (const [i, { seed, look: a, jeans }] of people.entries()) {
    const arch = ARCHETYPES[a.arch];
    const f = (await UltraFigure.create({ arch: a.arch, hair: undefined, palette: a.palette, swim: false, wear: a.wear }, makeBones(bodyDims(arch.body)), a.palette.map((c) => new Color(c)), bodyDims(arch.body), () => true))!;
    if (i === 0) yield;
    const names: string[] = [];
    f.group.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) names.push(o.name); });
    expect(names).toContain('ultra-eyes'); expect(names).not.toContain('ultra-brows');
    expect(names.includes('ultra-jeans'), `semínko ${seed}`).toBe(jeans);
    if (jeans) expect(names).not.toContain('ultra-shoes');
    if (names.includes('ultra-scarf')) expect(names).not.toContain('ultra-cap');
    expect(names.length, names.join()).toBeLessThanOrEqual(8);
    f.dispose();
  }
});
