import { readFileSync } from 'node:fs';
import { Color, Texture, Vector3, type BufferGeometry, type SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, expect, it, vi } from 'vitest';
import { BODIES, CUT, archetypeIndex } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import * as lay from '../../src/people/ultra/ultraHairLay';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

vi.mock('../../src/people/ultra/ultraAssets', async (o) => ({ ...await o<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
vi.mock('../../src/people/ultra/ultraHairLay', async (o) => ({ ...await o<typeof import('../../src/people/ultra/ultraHairLay')>() }));
afterEach(() => vi.restoreAllMocks());

/** síť, přes kterou se na záda díváme (m) */
const STEP = 0.003;

/** co je zezadu v každém bodě sítě vidět první a jestli je to vrstva kreslená naruby */
function fromBehind(loose: BufferGeometry, worn: BufferGeometry, index: ArrayLike<number>): Map<string, { y: number; z: number; inner: boolean }> {
  const seen = new Map<string, { y: number; z: number; inner: boolean }>(), p = worn.getAttribute('position'), q = loose.getAttribute('position'), n = loose.getAttribute('normal');
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => new Vector3().fromBufferAttribute(p, index[t + i])), [d, e, f] = [0, 1, 2].map((i) => new Vector3().fromBufferAttribute(q, index[t + i]));
    const normal = new Vector3(), at = new Vector3();
    for (let i = 0; i < 3; i++) normal.add(at.fromBufferAttribute(n, index[t + i]));
    const inner = e.sub(d).cross(f.sub(d)).dot(normal) < 0, area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    if (Math.abs(area) < 1e-10) continue;
    for (let r = Math.ceil(Math.min(a.y, b.y, c.y) / STEP); r * STEP <= Math.max(a.y, b.y, c.y); r++) for (let l = Math.ceil(Math.min(a.x, b.x, c.x) / STEP); l * STEP <= Math.max(a.x, b.x, c.x); l++) {
      const x = l * STEP - a.x, y = r * STEP - a.y, u = (x * (c.y - a.y) - (c.x - a.x) * y) / area, w = ((b.x - a.x) * y - x * (b.y - a.y)) / area;
      if (u < 0 || w < 0 || u + w > 1) continue;
      const z = a.z + (b.z - a.z) * u + (c.z - a.z) * w, known = seen.get(`${l},${r}`);
      if (!known || z < known.z) seen.set(`${l},${r}`, { y: r * STEP, z, inner });
    }
  }
  return seen;
}

it('vnitřní vrstva dlouhých vlasů na zádech nevykoukne a nikde po ní nezůstane díra', async () => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, ''); });
  const real = lay.layHair;
  let loose!: BufferGeometry;
  vi.spyOn(lay, 'layHair').mockImplementation((g, bed, k, fall) => { loose = g; return real(g, bed, k, fall); });
  const body = BODIES.findIndex((b) => b.id === 'woman'), dims = bodyDims(body), a = generatePerson(3, { temp: 8 });
  for (const cut of [CUT.CASUAL, CUT.COAT]) {
    const figure = await UltraFigure.create({ arch: archetypeIndex(body, cut), hair: 'long', palette: a.palette, swim: false, wear: { ...a.wear!, head: null, costume: undefined, tank: false, bag: null, scarf: null }, gear: {} }, makeBones(dims), a.palette.map((c) => new Color(c)), dims, () => true);
    const worn = (figure!.group.getObjectByName('ultra-hair-long') as SkinnedMesh).geometry, index = worn.getIndex()!.array, p = worn.getAttribute('position');
    const all = fromBehind(loose, worn, loose.getIndex()!.array), kept = fromBehind(loose, worn, index), end = Math.min(...Array.from(index, (i) => p.getY(i))) + 0.12;
    const patches = (seen: typeof all) => [...seen.values()].filter((s) => s.inner && s.z < 0 && s.y > end).length;
    expect(index.length).toBeLessThan(loose.getIndex()!.count);
    // už samotné položení na oděv drží pořadí vrstev, žádný pramen netrčí ven a nemá pod sebou tmavou plochu
    expect(patches(all)).toBeLessThan(20); // zbytek u límce kabátu schová výběr vrstev, viz `kept`
    const n = worn.getAttribute('normal');
    for (const i of new Set(index)) if (p.getZ(i) < -0.05 && p.getY(i) > end && p.getY(i) < 1.42) expect(n.getY(i)).toBeGreaterThan(-0.4);
    expect(patches(kept)).toBeLessThan(4);
    expect([...all.keys()].filter((at) => !kept.has(at))).toEqual([]);
  }
});
