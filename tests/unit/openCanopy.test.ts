import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { buildingStyle, buildLodGeometry, buildTileQuadrants, canopyEave, LOD_MIN_AREA, simplifyLodList } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { RAIL_YARDS } from '../../src/roads/railYards';
import { canopyColumns, canopyPosts, canopySlab, isOpenCanopy, platformPosts, setCanopyHeights, standsUnder } from '../../src/world/openCanopy';

const p = new Float32Array([0, 0, 24, 0, 24, 8, 0, 8]);
const hole = new Float32Array([10, 0.3, 14, 0.3, 14, 3, 10, 3]);
const rec = { id: 7213206, t: 'roof', p, holes: [hole], h: 5 };
const placed = { rec, base: 0, top: 5, freeEdges: new Set([0, 1, 2, 3]) };
const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const bridges = { walls: [], deckAt: () => null };

describe('Střecha bez stěn', () => {
  it('otevře střechy podle druhu a rozměrů, haly a horní hmoty domů nechá se stěnami', () => {
    const box = (w: number, d: number) => new Float32Array([0, 0, w, 0, w, d, 0, d]);
    expect(isOpenCanopy(rec)).toBe(true);
    expect(isOpenCanopy({ t: 'yes', p, h: 5 })).toBe(false);
    expect(isOpenCanopy({ t: 'roof', p: box(3.7, 1.5), h: 4.9 })).toBe(true); // zastávka Právnická fakulta
    expect(isOpenCanopy({ t: 'roof', p: box(300, 11), h: 6 })).toBe(true); // nástupiště
    expect(isOpenCanopy({ t: 'roof', p: box(100, 18), h: 18 })).toBe(true); // vysoká markýza
    expect(isOpenCanopy({ t: 'roof', p: box(53, 53), h: 5.8 })).toBe(false); // hala
    expect(isOpenCanopy({ t: 'roof', p: box(15, 15), h: 14.2, roof: 'hipped' })).toBe(false); // valba domu
    expect(isOpenCanopy({ t: 'roof', p: box(15, 15), h: 5, roof: 'hipped' })).toBe(true);
    expect(isOpenCanopy({ t: 'roof', p: box(15, 15), h: 8, minH: 4 })).toBe(false); // vlastní spodní hrana
  });

  it('malá střecha má tenkou desku a štíhlé sloupky na rozích, velká silnější', () => {
    const stop = { p: new Float32Array([0, 0, 3.7, 0, 3.7, 1.5, 0, 1.5]), h: 4.9 };
    const small = canopyPosts(stop), big = canopyPosts(rec);
    const side = (q: number[]) => Math.hypot(q[2] - q[0], q[3] - q[1]);
    expect(small.length).toBe(4);
    expect(side(small[0])).toBeLessThan(0.12);
    expect(side(big[0])).toBeGreaterThan(0.2);
    expect(canopySlab(stop.p)).toBeLessThan(canopySlab(p) / 1.8);
  });

  it('u zdi domu sloupky vynechá a vozovku pod sebou nezatarasí', () => {
    const wall = canopyPosts(rec, [], (_, z) => z < 0);
    expect(wall.length).toBeGreaterThan(0);
    expect(wall.every((q) => q[1] > 4)).toBe(true);
    const drive = { t: 'residential', w: 6, p: new Float32Array([12, -20, 12, 20]) };
    for (const q of canopyPosts(rec, [drive])) expect(Math.abs((q[0] + q[4]) / 2 - 12)).toBeGreaterThan(3);
  });

  it('bez výšky v OSM má světlou výšku podle plochy, uvedenou výšku a dům nechá být', () => {
    const box = (w: number, d: number) => new Float32Array([0, 0, w, 0, w, d, 0, d]);
    // náhodné výšky z pipeline: zastávka u Právnické fakulty 4,9 m, dlouhý přístřešek 5,3 m
    const stop = { id: 1376132188, t: 'roof', p: box(3.7, 1.5), h: 4.9 }, long = { id: 26085341, t: 'roof', p: box(86, 19), h: 5.3 };
    const level = { id: 5, t: 'roof', p: box(10, 10), h: 4.3 }, gazebo = { id: 6, t: 'roof', p: box(7, 7), h: 4.3, roof: 'pyramidal' };
    const tall = { id: 610881065, t: 'roof', p: box(92, 19), h: 18 }, given = { ...stop, h: 5.5 }, house = { ...stop, t: 'yes' };
    const list = [stop, long, level, gazebo, tall, given, house];
    expect(setCanopyHeights(list)).toBe(5);
    const clear = (b: typeof stop) => b.h - canopySlab(b.p);
    expect(clear(stop)).toBeGreaterThan(2.55); expect(clear(stop)).toBeLessThan(3.05);
    expect(clear(level)).toBeGreaterThan(3.45); expect(clear(level)).toBeLessThan(4.55);
    expect(clear(long)).toBeGreaterThan(4.45); expect(clear(long)).toBeLessThan(5.3);
    expect(canopyEave({ rec: gazebo, base: 0, top: gazebo.h }) - canopySlab(gazebo.p)).toBeGreaterThan(3.4);
    expect([tall.h, given.h, house.h]).toEqual([12.4, 5.5, 4.9]); // první má výšku z modelu povrchu IPR
    const before = list.map((b) => b.h);
    setCanopyHeights(list); // zápis do LOD a opakování výšku nezmění
    expect(list.map((b) => b.h)).toEqual(before);
  });

  it('výška roste s plochou plynule, zjednodušený obrys v dálce ji nezmění o víc než pár decimetrů', () => {
    const at = (area: number) => { const b = { id: 286817900, t: 'roof', h: 4.3, p: new Float32Array([0, 0, 10, 0, 10, area / 10, 0, area / 10]) }; setCanopyHeights([b]); return b.h; };
    for (let area = 15; area < 600; area *= 1.05) { const step = at(area * 1.05) - at(area); expect(step).toBeGreaterThanOrEqual(-0.01); expect(step, `${area} m²`).toBeLessThan(0.25); }
  });

  it('krytina je plech nebo lepenka, tašky jen podle OSM', () => {
    const big = { id: 610881065, t: 'roof', h: 18, p: new Float32Array([0, 0, 92, 0, 92, 19, 0, 19]) };
    expect(buildingStyle(big)).toMatchObject({ roofShape: 'flat', covering: 'metal', surface: 'membrane' });
    expect(buildingStyle({ ...big, roof: 'gabled', h: 6 }).covering).toBe('metal');
    expect(buildingStyle({ ...big, rm: 'roof_tiles' }).covering).toBe('tile');
    expect(buildingStyle({ ...big, rc: 'red' }).covering).toBe('tile');
  });

  it('velká střecha s průjezdy na dlouhé straně stojí i na rozích', () => {
    const wide = { p: new Float32Array([0, 0, 43, 0, 43, 15, 0, 15]), h: 5.5 };
    const drives = [7.2, 21.5, 35.8].map((x) => ({ p: new Float32Array([x, -5, x, 20]), t: 'residential' as const, w: 6 }));
    expect(canopyPosts(wide, drives).length).toBeGreaterThanOrEqual(4);
    // mezi dvěma domy ji nesou zdi, sloupky nepotřebuje
    expect(canopyPosts(wide, [], (_, z) => z < 0 || z > 15)).toEqual([]);
  });

  // Zvednuté části (minH) lod.bin nerozlišuje, v dálce je z nich deska v téže výšce.
  it('zblízka i v dálce je táž střecha buď bez stěn, nebo dům (všechny dlaždice)', () => {
    const dir = 'public/data/world/', near = new Map<number, boolean>();
    const load = (f: string) => unpackWorldSync(readFileSync(dir + f));
    for (const f of readdirSync(dir).filter((n) => n.startsWith('t_'))) {
      for (const b of decodeTile(load(f)).buildings) if (b.t === 'roof' && !b.minH) near.set(b.id, isOpenCanopy(b));
    }
    const far = decodeLod(load('lod.bin')).tiles.flatMap((t) => t.buildings).filter((b) => near.has(b.id));
    expect(far.length).toBeGreaterThan(300);
    expect(far.filter((b) => isOpenCanopy(b) !== near.get(b.id)).map((b) => b.id)).toEqual([]);
    expect([near.get(1053839775), near.get(1227757265)]).toEqual([true, false]);
  }, 60_000);

  it('stříška nad vchodem visí na zdi, volně stojící má sloupky', () => {
    const awning = { p: new Float32Array([0, 0, 2, 0, 2, 2, 0, 2]), h: 4.3 };
    expect(canopyPosts(awning, [], (_, z) => z < 0)).toEqual([]);
    expect(canopyPosts(awning).length).toBe(4);
    expect(canopyPosts({ p: new Float32Array([0, 0, 6, 0, 6, 4, 0, 4]), h: 4.3 }, [], (_, z) => z < 0).length).toBeGreaterThan(0);
  });

  it('přednost má přístřešek z mobiliáře, ale jen před malou střechou', () => {
    const stop = new Float32Array([0, 0, 3.7, 0, 3.7, 1.5, 0, 1.5]);
    expect(standsUnder(stop, 2, 0.7)).toBe(true);
    expect(standsUnder(stop, 2, 3)).toBe(true);
    expect(standsUnder(stop, 2, 5)).toBe(false);
    expect(standsUnder(p, 5, 5)).toBe(false);
    const gone = { ...placed, canopyPosts: null };
    expect(buildTileQuadrants([gone], () => false, 25, 10).every((g) => !g)).toBe(true);
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('a', [gone]);
    expect(c.segmentCount).toBe(0);
    expect(c.groundAt(6, 4.5, 5).y).toBe(0);
  });

  it('v existující dávce kreslí horní plochu a podhled, ale pod deskou jen sloupky', () => {
    const [g] = buildTileQuadrants([placed], () => false, 25, 10);
    expect(g).not.toBeNull();
    expect(g!.detail).toBeUndefined(); // žádná římsa
    const columns = canopyColumns(rec, 5, terrain.heightAt);
    expect(columns.length).toBeGreaterThan(0);
    expect(columns.some(({ p }) => p.some((x, i) => i % 2 === 0 && pointInRing(x, p[i + 1], hole)))).toBe(false);
    const { position, normal, index } = g!;
    const upArea = [0, 0];
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = Array.from(index.subarray(i, i + 3), (v) => v * 3);
      if (normal[a + 1]) {
        const cross = (position[b + 2] - position[a + 2]) * (position[c] - position[a])
          - (position[b] - position[a]) * (position[c + 2] - position[a + 2]);
        expect(cross * normal[a + 1]).toBeGreaterThan(0);
        upArea[normal[a + 1] > 0 ? 0 : 1] += Math.abs(cross) / 2;
      } else if (position[a + 1] < 4) {
        expect(columns.some((col) => col.p.some((x, k) => k % 2 === 0 && Math.hypot(
          x - position[a], col.p[k + 1] - position[a + 2],
        ) < 1e-4))).toBe(true);
      }
    }
    for (const area of upArea) expect(area).toBeCloseTo(24 * 8 - 4 * 2.7);

    const distant = buildLodGeometry([{ b: rec, base: 0, tx: 7, tz: -4 }])!;
    for (let i = 1; i < distant.position.length; i += 3) expect(distant.position[i]).toBeGreaterThan(4.5);
    expect([...distant.extra.slice(0, 2)]).toEqual([7, -4]);
  });

  it('v LOD2 zachová i dvě malé desky, aniž ruší plošný limit pro běžné budovy', () => {
    const small = { p: new Float32Array([0, 0, 10, 0, 10, 3.4, 0, 3.4]), h: 5.5 };
    const list = [364475335, 364475439, 123].map((id) => ({
      b: { ...small, id, t: id === 123 ? 'yes' : 'roof' }, base: 0, tx: 7, tz: -4,
    }));
    const lod2 = simplifyLodList(list, LOD_MIN_AREA[2], true);
    expect(lod2.map(({ b }) => b.id)).toEqual([364475335, 364475439]);
    const g = buildLodGeometry(lod2)!;
    for (let i = 1; i < g.position.length; i += 3) expect(g.position[i]).toBeGreaterThan(5);
    expect(simplifyLodList(list, LOD_MIN_AREA[3])).toEqual([]);
  });

  it('odsadí podpěry od pěší osy i s rezervou pro dva směry chůze', () => {
    const road = { id: 1, w: 2, t: 'footway', p: new Float32Array([0, 1.25, 24, 1.25]) };
    const roads = [road];
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('a', [placed], roads);
    const canopies = canopyPosts(rec, roads);
    const columns = canopyColumns(rec, 5, terrain.heightAt, canopies);
    expect(columns.length).toBeGreaterThan(0);
    expect(columns.some(({ p }) => p[1] > 2.5 && p[1] < 4)).toBe(true);
    for (let x = 0; x <= 24; x += 0.1) {
      for (const lat of [-0.9, 0, 0.9]) expect(c.resolve(x, 1.25 + lat, 0.35, 0).hit).toBe(false);
    }
    const [g] = buildTileQuadrants([{ ...placed, canopyPosts: canopies }], () => false, 25, 10);
    const bases = Array.from({ length: g!.position.length / 3 }, (_, i) => g!.position.subarray(i * 3, i * 3 + 3))
      .filter(([, y]) => y < 0);
    expect(bases.length).toBe(columns.length * 8);
    expect(bases.every(([x, , z]) => c.resolve(x, z, 0.35, 0).hit)).toBe(true);
    expect(canopyPosts(rec, [{ ...road, tunnel: 1 }])).toEqual(canopyPosts(rec));
  });

  it('neuzavírá půdorys, blokuje jen sloupky a zachovává kolizi samostatné budovy', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('a', [placed, { rec: { id: 364475311, p: hole, h: 7 }, base: 0, top: 7 }]);
    for (let x = -1; x <= 25; x += 0.25) {
      expect(c.inside(x, 4.5, 0)).toBe(false);
      expect(c.resolve(x, 4.5, 0.35, 0).hit).toBe(false);
    }
    const [{ p, base }] = canopyColumns(rec, 5, terrain.heightAt);
    expect(c.resolve((p[0] + p[4]) / 2, (p[1] + p[5]) / 2, 0.35, base).hit).toBe(true);
    const x = (p[0] + p[4]) / 2, z = (p[1] + p[5]) / 2;
    expect(c.inside(x, z, 0)).toBe(true);
    expect(c.inside(12, 1, 0)).toBe(true);
    expect(c.groundAt(6, 4.5, 0).y).toBe(0);
    expect(c.groundAt(6, 4.5, 5).y).toBe(5);
    c.removeTile('a');
    expect(c.segmentCount).toBe(0);
    expect(c.inside(x, z, 0)).toBe(false);
    expect(c.groundAt(6, 4.5, 5).y).toBe(0);
  });
});

describe('zastřešení nástupišť', () => {
  // střechy hlavního nádraží z dlaždic: úzká, přesahující konec nástupiště, oblouková a pruh mezi domem a halou
  const load = (id: number) => readdirSync('public/data/world').filter((f) => /^t_[123]_[01]\.bin$/.test(f))
    .flatMap((f) => decodeTile(readFileSync(`public/data/world/${f}`)).buildings).find((b) => b.id === id)!;
  const inside = (x: number, z: number, gap: number) => RAIL_YARDS.flatMap((y) => y.platforms).some(({ rows }) => rows.some((b, i) => {
    const a = rows[i - 1];
    if (!a || !pointInRing(x, z, [a[0], a[1], a[2], a[3], b[2], b[3], b[0], b[1]])) return false;
    return [0, 2].every((k) => Math.abs((x - a[k]) * (b[k + 1] - a[k + 1]) - (z - a[k + 1]) * (b[k] - a[k])) / Math.hypot(b[k] - a[k], b[k + 1] - a[k + 1]) > gap);
  }));

  it.each([492398496, 492398499, 492398495, 492398501])('sloupky střechy %i stojí na nástupišti metr od hrany a mimo zářivky', (id) => {
    const roof = load(id), posts = platformPosts(roof)!, lamps = RAIL_YARDS.flatMap((y) => y.platforms.flatMap((p) => p.lamps));
    expect(posts.length).toBeGreaterThanOrEqual(8);
    expect(canopyPosts(roof)).toEqual(posts);
    for (const q of posts) {
      for (let k = 0; k < 8; k += 2) expect(inside(q[k], q[k + 1], 1) && pointInRing(q[k], q[k + 1], roof.p)).toBe(true);
      const x = (q[0] + q[4]) / 2, z = (q[1] + q[5]) / 2;
      expect(Math.min(...lamps.map(([lx, lz]) => Math.hypot(lx - x, lz - z)))).toBeGreaterThan(1.4);
    }
  });

  it('střecha mimo nástupiště se řídí společným pravidlem', () => {
    expect(platformPosts(load(446087194))).toBeNull();
    expect(platformPosts({ p: new Float32Array([0, 0, 40, 0, 40, 8, 0, 8]) })).toBeNull();
  });
});
