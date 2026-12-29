import { rayBands } from '../lib/rayBands';
import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { BufferGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, SkinnedMesh, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ARCHETYPES, BODIES, CUT, archetypeIndex, type HairStyle } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import * as lay from '../../src/people/ultra/ultraHairLay';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { BONE } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

// Souborem prochází jediný worker. Mezi výpočty musí převzít odpovědi Vitestu.
afterEach(async () => { await setImmediate(); });

vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
vi.mock('../../src/people/ultra/ultraHairLay', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraHairLay')>() }));
const { layHair } = lay;
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

type Bag = 'backpack' | 'crossbody' | 'shoulder' | null;
const WORN: [string, number, Bag, boolean][] = [['kabát a batoh', CUT.COAT, 'backpack', false], ['kabát, brašna a šála', CUT.COAT, 'crossbody', true], ['bunda, batoh a šála', CUT.JACKET, 'backpack', true], ['košile a taška', CUT.CASUAL, 'shoulder', false], ['svršek bez tašky', CUT.CASUAL, null, false]];

describe('dlouhé vlasy leží na oděvu, límci, šále i popruzích', () => {
  // Každý účes s každým oblečením je samostatný test, celá postava trvala na pomalém stroji CI přes 30 s.
  const cases = BODIES.flatMap((b, body) => (['long', 'ponytail', 'bob'] as HairStyle[]).flatMap((hair) =>
    WORN.filter(([, cut]) => archetypeIndex(body, cut as (typeof CUT)['COAT']) >= 0).map((worn) => [b.id, hair, worn[0], body, worn] as const)));
  it.each(cases)('%s, %s, %s', async (id, hair, name, body, [, cut, bag, scarf]) => {
    const mat = new MeshBasicMaterial({ side: DoubleSide }), ray = new Raycaster(), back = new Vector3(0, 0, -1), front = new Vector3(0, 0, 1), c = new Vector3(), v = new Vector3(), from = new Vector3();
    const style = generatePerson(1, { temp: 8 }).wear!, dims = bodyDims(body), k = dims.height / 1.78;
    const arch = archetypeIndex(body, cut as (typeof CUT)['COAT']);
    let loose: BufferGeometry | undefined;
    const read: number[] = [], spy = vi.spyOn(lay, 'layHair').mockImplementation((g, bed, scale, fall) => {
      loose = g;
      const spies = bed.map((b) => vi.spyOn(b.geometry, 'getIndex')), r = layHair(g, bed, scale, fall);
      read.push(...spies.map((s) => s.mock.calls.length)); spies.forEach((s) => s.mockRestore());
      return r;
    });
    const a = generatePerson(3, { temp: 8 });
    const f = (await UltraFigure.create({ arch, hair, palette: a.palette, swim: false, wear: { ...style, head: null, costume: undefined, tank: false, bag, scarf: scarf ? 0x884422 : null }, gear: {} }, makeBones(dims), a.palette.map((q) => new Color(q)), dims, () => true))!;
    spy.mockRestore();
    const at = `${id}, ${hair}, ${name}`, mesh = f.group.getObjectByName(`ultra-hair-${hair}`) as SkinnedMesh | undefined;
    if (!mesh) { f.dispose(); return; }
    expect(Math.max(...read), `${at}: konstruktor nic nepočítá`).toBe(0);
    const solid: Mesh[] = [], carried: Mesh[] = [], rest = new Vector3().fromArray((f as unknown as { rest: number[][] }).rest[BONE.CHEST]);
    f.group.traverseVisible((o) => { if (/^ultra-(coat|jacket|shirt|tee|scarf|wear-rollneck)$/.test(o.name)) solid.push(new Mesh((o as SkinnedMesh).geometry as BufferGeometry, mat)); });
    const own = bag && (f as unknown as { trims: Mesh[] }).trims.find((m) => m.name === `ultra-wear-${bag}`);
    if (own) { const m = new Mesh(own.geometry, mat); if (!(own instanceof SkinnedMesh)) m.position.copy(rest); m.updateMatrixWorld(true); carried.push(m); }
    expect(solid.length, at).toBeGreaterThan(0); expect(carried.length, at).toBe(bag ? 1 : 0);
    const g = mesh.geometry, p = g.getAttribute('position'), index = g.getIndex()!.array, top = (f as unknown as { rest: number[][] }).rest[BONE.L_UPPER_ARM][1] + 0.08 * k, step = 3 * Math.max(1, Math.floor(index.length / 3 / 160));
    const clothHit = rayBands(solid), strapHit = rayBands(carried);
    let inside = 0, seen = 0;
    for (let q = 0; q < index.length; q += step) {
      c.set(0, 0, 0); for (let e = 0; e < 3; e++) c.add(v.fromBufferAttribute(p, index[q + e])); c.divideScalar(3);
      if (c.y > top) continue;
      // popruh leží pod vlasy, samotný batoh (víc než 5 cm nad látkou) je přimáčkne k zádům
      const outer = (z: number, way: Vector3) => {
        ray.set(from.set(c.x, c.y, z), way);
        const cloth = clothHit(ray)?.point.z, strap = strapHit(ray)?.point.z;
        return cloth !== undefined && strap !== undefined && (strap - cloth) * z > 0 && Math.abs(strap - cloth) < 0.05 * k ? strap : cloth;
      };
      const zb = outer(-1, front), zf = outer(1, back);
      if (zb === undefined || zf === undefined) continue;
      seen++;
      if (Math.min(c.z - zb, zf - c.z) > 0.002) inside++;
    }
    if (hair !== 'bob') expect(seen, at).toBeGreaterThan(5);
    // vlasy se jen přiloží: žádný pramen neuskočí daleko; rozpuštěné se pod rameny navíc zkrátí
    let far = 0, end = Infinity;
    const shoulder = top - 0.08 * k, before = loose!.getAttribute('position'), normal = g.getAttribute('normal');
    for (const i of new Set(Array.from(index))) {
      end = Math.min(end, p.getY(i));
      expect(Math.abs(c.fromBufferAttribute(normal, i).length() - 1), `${at}: normála`).toBeLessThan(0.01);
      if (hair !== 'long' || before.getY(i) > shoulder) far = Math.max(far, v.fromBufferAttribute(p, i).distanceTo(c.fromBufferAttribute(before, i)));
    }
    expect(far / k, `${at}: posun`).toBeLessThan(0.13);
    if (hair === 'long') { expect((shoulder - end) / k, `${at}: délka k lopatkám`).toBeGreaterThan(0.12); expect((shoulder - end) / k, at).toBeLessThan(0.28); }
    expect(inside / Math.max(1, seen), `${at}: vlasy v oděvu`).toBeLessThan(0.02);
    f.dispose();
  }, 15_000);
});
