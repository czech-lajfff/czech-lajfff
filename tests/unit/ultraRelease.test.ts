import { readFileSync } from 'node:fs';
import { BufferGeometry, Color, Mesh, Texture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { personFeatures } from '../../src/people/features';
import { generatePerson } from '../../src/people/generator';
import { loadUltraBody, releaseUltraGpu } from '../../src/people/ultra/ultraAssets';
import { layHair, SPARE_HAIR, wearHair } from '../../src/people/ultra/ultraHairLay';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

const loaded: Texture[] = [];
/** účesy, které sestavení lidé opravdu dostali */
const hairs = new Set<string>();
let downloads = 0;
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    downloads++;
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
  vi.spyOn(TextureLoader.prototype, 'loadAsync').mockImplementation(async () => { downloads++; const t = new Texture<HTMLImageElement>(); loaded.push(t); return t; });
});
afterAll(() => vi.restoreAllMocks());

/** sestaví lidi od zimy do léta, vrátí jejich sítě a zase je zruší */
async function crowd(): Promise<BufferGeometry[]> {
  const seen = new Set<BufferGeometry>();
  for (let n = 0; n < 36; n++) {
    const a = generatePerson(n * 7 + 1, { temp: [-8, 10, 31][n % 3] }), dims = bodyDims(a.body);
    // účes jako v davu (UltraCrowd)
    const { hair } = personFeatures(a.arch, a.scale, a.palette, a.wear);
    hairs.add(hair);
    const f = (await UltraFigure.create({ arch: a.arch, hair, palette: a.palette, swim: false, wear: a.wear, gear: {} }, makeBones(dims), a.palette.map((c) => new Color(c)), dims, () => true))!;
    for (const _ of f.shadeSteps()) { /* stín */ }
    f.group.traverse((o) => { if (o instanceof Mesh) seen.add(o.geometry); });
    f.dispose();
  }
  return [...seen];
}

it('po vypnutí Ultra nezůstane na kartě žádná síť ani textura a nové zapnutí nic nestahuje', async () => {
  const freed = new Set<object>(), watch = (o: BufferGeometry | Texture) => o.addEventListener('dispose', () => freed.add(o));
  const first = await crowd();
  // bez dlouhých účesů by se položené vlasy vůbec nezkoušely
  expect([...hairs]).toEqual(expect.arrayContaining(['long', 'ponytail', 'bob']));
  // spojené stíny ruší poslední postava sama
  const kept = first.filter((g) => g.userData.bytes === undefined);
  kept.forEach(watch); loaded.forEach(watch);
  expect(kept.length).toBeGreaterThan(60);
  expect(loaded.length).toBeGreaterThan(15);
  releaseUltraGpu();
  await new Promise((r) => setTimeout(r, 0));
  expect(loaded.filter((t) => !freed.has(t)).length).toBe(0);
  expect(kept.filter((g) => !freed.has(g)).map((g) => `${g.attributes.position.count}`)).toEqual([]);
  const before = downloads, again = await crowd();
  expect(downloads).toBe(before);
  // tytéž sítě i data: nic se nepočítá znovu
  expect(again.filter((g) => first.includes(g)).length).toBeGreaterThanOrEqual(kept.length - 1);
  for (const g of again) for (const a of Object.values(g.attributes)) expect((a as { array?: ArrayLike<number> }).array?.length ?? 1).toBeGreaterThan(0);
}, 120000);

it('položených účesů, které nikdo nenosí, zůstane jen omezený počet; nošený se nezahodí', async () => {
  const body = await loadUltraBody('woman'), hair = body.parts.get('hair-long')!.geometry, skin = body.parts.get('skin')!.geometry;
  // jiná spodní mez = jiná kombinace oděvu pod vlasy
  const lay = (n: number) => layHair(hair, [{ geometry: skin, below: 1.3 + n * 1e-4 }], 1);
  const freed = new Set<object>(), own = lay(0), take = wearHair(own);
  own.addEventListener('dispose', () => freed.add(own));
  const others = Array.from({ length: SPARE_HAIR + 6 }, (_, n) => {
    const g = lay(n + 1);
    g.addEventListener('dispose', () => freed.add(g));
    return g;
  });
  expect(others.filter((g) => freed.has(g))).toEqual(others.slice(0, 6));
  expect(freed.has(own)).toBe(false);
  expect(lay(0)).toBe(own);
  expect(lay(SPARE_HAIR + 6)).toBe(others.at(-1));
  expect(lay(1)).not.toBe(others[0]);
  take();
  expect(freed.has(others[7])).toBe(true);
  expect(lay(0)).toBe(own);
}, 60000);
