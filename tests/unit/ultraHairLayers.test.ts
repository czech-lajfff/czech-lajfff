import { readFileSync } from 'node:fs';
import { Color, Texture, type BufferGeometry, type SkinnedMesh } from 'three';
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
const glbCache = new Map<string, Uint8Array>();
const readGlb = (url: string) => {
  const path = `public/${url.slice(url.indexOf('people-ultra'))}`;
  let bytes = glbCache.get(path);
  if (!bytes) glbCache.set(path, bytes = new Uint8Array(readFileSync(path)));
  return bytes.slice().buffer;
};

/** co je zezadu v každém bodě sítě vidět první a jestli je to vrstva kreslená naruby */
function fromBehind(loose: BufferGeometry, worn: BufferGeometry, index: ArrayLike<number>): Map<number, { y: number; z: number; inner: boolean }> {
  const seen = new Map<number, { y: number; z: number; inner: boolean }>();
  const pa = worn.getAttribute('position').array as ArrayLike<number>;
  const qa = loose.getAttribute('position').array as ArrayLike<number>;
  const na = loose.getAttribute('normal').array as ArrayLike<number>;
  for (let t = 0; t < index.length; t += 3) {
    const i0 = index[t] * 3, i1 = index[t + 1] * 3, i2 = index[t + 2] * 3;
    const ax = pa[i0], ay = pa[i0 + 1], az = pa[i0 + 2];
    const bx = pa[i1], by = pa[i1 + 1], bz = pa[i1 + 2];
    const cx = pa[i2], cy = pa[i2 + 1], cz = pa[i2 + 2];
    const ex = qa[i1] - qa[i0], ey = qa[i1 + 1] - qa[i0 + 1], ez = qa[i1 + 2] - qa[i0 + 2];
    const fx = qa[i2] - qa[i0], fy = qa[i2 + 1] - qa[i0 + 1], fz = qa[i2 + 2] - qa[i0 + 2];
    const nx = na[i0] + na[i1] + na[i2], ny = na[i0 + 1] + na[i1 + 1] + na[i2 + 1], nz = na[i0 + 2] + na[i1 + 2] + na[i2 + 2];
    const inner = (ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz < 0;
    const bax = bx - ax, bay = by - ay, cax = cx - ax, cay = cy - ay;
    const area = bax * cay - cax * bay;
    if (Math.abs(area) < 1e-10) continue;
    const r0 = Math.ceil(Math.min(ay, by, cy) / STEP), r1 = Math.floor(Math.max(ay, by, cy) / STEP);
    const l0 = Math.ceil(Math.min(ax, bx, cx) / STEP), l1 = Math.floor(Math.max(ax, bx, cx) / STEP);
    for (let r = r0; r <= r1; r++) {
      const y = r * STEP - ay;
      const rowKey = (r + 32768);
      for (let l = l0; l <= l1; l++) {
        const x = l * STEP - ax;
        const u = (x * cay - cax * y) / area, w = (bax * y - x * bay) / area;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const z = az + (bz - az) * u + (cz - az) * w;
        const k = (l + 32768) * 65536 + rowKey;
        const known = seen.get(k);
        if (!known || z < known.z) seen.set(k, { y: r * STEP, z, inner });
      }
    }
  }
  return seen;
}

const body = BODIES.findIndex((b) => b.id === 'woman'), dims = bodyDims(body), person = generatePerson(3, { temp: 8 });
// Sestavení první podrobné postavy se na pomalém runneru nevejde do pěti sekund a rozdělit nejde.
// Test ji jen čte, proto se obě postaví při načtení souboru.
async function build(cut: Parameters<typeof archetypeIndex>[1]) {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(readGlb(url), ''); });
  const real = lay.layHair;
  let loose!: BufferGeometry;
  vi.spyOn(lay, 'layHair').mockImplementation((g, bed, k, fall) => { loose = g; return real(g, bed, k, fall); });
  try {
    return { figure: await UltraFigure.create({ arch: archetypeIndex(body, cut), hair: 'long', palette: person.palette, swim: false, wear: { ...person.wear!, head: null, costume: undefined, tank: false, bag: null, scarf: null }, gear: {} }, makeBones(dims), person.palette.map((c) => new Color(c)), dims, () => true), loose };
  } finally {
    vi.restoreAllMocks();
  }
}
const figures = { CASUAL: await build(CUT.CASUAL), COAT: await build(CUT.COAT) };

it.each(['CASUAL', 'COAT'] as const)('vnitřní vrstva dlouhých vlasů na zádech nevykoukne a nikde po ní nezůstane díra (%s)', (label) => {
  const { figure, loose } = figures[label];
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
});
