import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { Box3, BufferGeometry, Color, Group, Mesh, Raycaster, Vector3 } from 'three';
import { pointInRing } from '../../src/core/util';
import { TowerKit } from '../../src/world/towerModels';
import { LandmarkBatches } from '../../src/world/Landmarks';
import { ColorBatch } from '../../src/world/colorBatch';
import { Collision } from '../../src/world/Collision';
import { addStrahovCollision, strahovMonastery } from '../../src/world/strahovMonastery';
import { STRAHOV_MASS as MASS } from '../../src/world/strahovMass';
import { BARE_WALLS, PASSAGE, POND } from '../../src/world/strahovPlan';

it('Strahov: dva vrcholy zvonic ve výšce 56,6 m u závěru i v siluetě', () => {
  const counts = [0, 1, 2].map(lod => {
    const kit = new TowerKit();
    kit.lod = lod;
    strahovMonastery(kit);
    kit.group.updateMatrixWorld(true);
    let tris = 0;
    const tips: Vector3[] = [];
    for (const child of kit.group.children as Mesh[]) {
      const g = child.geometry;
      tris += (g.index?.count ?? g.attributes.position.count) / 3;
      const box = new Box3().setFromObject(child);
      expect(box.max.y).toBeLessThanOrEqual(56.61);
      if (box.max.y > 56) tips.push(box.getCenter(new Vector3()));
    }
    expect(tips).toHaveLength(2);
    expect(tips[0].distanceTo(tips[1])).toBeCloseTo(28.25, 1);
    // Oba dvory z otvorů v OSM 6268801 jsou volné; mezi nimi stojí knihovní křídlo.
    const filled = (x: number, z: number) => kit.walls.some(w => pointInRing(x, z, w.p));
    expect(filled(-54, 10)).toBe(false);
    expect(filled(-25, 8)).toBe(false);
    expect(filled(-10, 9)).toBe(true); // nádrž s obrubou v rajském dvoře
    if (lod < 2) expect(filled(-36, 8)).toBe(true); // kolize se přebírá jen z plného modelu
    return tris;
  });
  console.log('Strahov LOD0/1/2:', counts.join(' / '));
  for (const [i, cap] of [4575, 2229, 121].entries()) expect(counts[i]).toBeLessThan(cap);
  expect(counts[0]).toBeGreaterThan(counts[1]);
  expect(counts[1]).toBeGreaterThan(counts[2]);
});

it('v dlaždici mizí konvent a osm částí baziliky, nikoli sv. Roch či nízké přístavky', () => {
  const tile = decodeTile(readFileSync(new URL('../../public/data/world/t_-5_0.bin', import.meta.url)));
  const basilica = tile.buildings.filter(b => b.name === 'Bazilika Nanebevzetí Panny Marie');
  expect(basilica).toHaveLength(8);
  expect(basilica.every(isHiddenBuilding)).toBe(true);
  for (const id of [6268801, 32889657, 602060585, 602060587, 602060590]) {
    const b = tile.buildings.find(b => b.id === id);
    expect(b, String(id)).toBeDefined();
    expect(isHiddenBuilding(b!)).toBe(id === 6268801);
  }
});

it.each([0, 1])('průjezd 388837574 má v LOD%i volnou osu, nadpraží a pevné boky', lod => {
  const tile = decodeTile(readFileSync(new URL('../../public/data/world/t_-5_0.bin', import.meta.url)));
  const road = tile.roads.find(r => r.id === 388837574)!;
  expect(road.bp).toBe(1);
  const [ax, az, bx, bz] = road.p;
  const length = Math.hypot(bx - ax, bz - az);
  const direction = new Vector3(bx - ax, 0, bz - az).normalize();
  const side = new Vector3(-direction.z, 0, direction.x);
  const site = TOWERS.find(t => t.key === 'strahovMonastery')!;
  const kit = new TowerKit();
  kit.lod = lod;
  strahovMonastery(kit);
  kit.group.position.set(site.c[0], 0, site.c[1]);
  kit.group.rotation.y = -site.a;
  kit.group.updateMatrixWorld(true);
  const collision = new Collision(
    { bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: () => 0, water: { pool: () => 0 } } as never,
    { walls: [], deckAt: () => null } as never, [road.p],
  );
  addStrahovCollision(collision, site, kit, 0);
  // Při chybějící spojce vychází tento vzorek jako nejbližší volný k obrazárně.
  expect(collision.inside(-2255.919, 127.896, .5)).toBe(true);
  const point = (offset: number, y: number) => new Vector3(ax, y, az).addScaledVector(side, offset);
  // líce křídla podle IPR leží až 0,4 m od konců cesty v OSM
  const hits = (p: Vector3) => new Raycaster(p.addScaledVector(direction, -1), direction, 0, length + 2).intersectObject(kit.group);
  for (const offset of [-1.5, 0, 1.5]) {
    expect(hits(point(offset, 2.2))).toHaveLength(0);
    for (let i = 0; i <= 240; i++) {
      const { x, z } = point(offset, 0).addScaledVector(direction, i * length / 240);
      expect(collision.freeSpot(x, z, .35, 0)).not.toBeNull();
    }
  }
  expect(hits(point(0, 5)).length).toBeGreaterThan(0);
  for (const offset of [-3, 3]) {
    const [hit] = hits(point(offset, 2.2));
    expect(hit).toBeDefined();
    expect(collision.resolve(hit.point.x, hit.point.z, .35, 0).hit).toBe(true);
    const { x, z } = point(offset, 0).addScaledVector(direction, length / 2);
    expect(collision.inside(x, z, .5)).toBe(true);
    expect(collision.freeSpot(x, z, .35, 0)).toBeNull();
  }
});

it('zdi doplněné k hmotě končí přesně na okapu střechy', () => {
  const at = ([x, z]: readonly number[]) => {
    const ys: number[] = [];
    for (const i of MASS.roof) if (MASS.v[i * 3] === Math.round(x * 10) && MASS.v[i * 3 + 2] === Math.round(z * 10)) ys.push(MASS.v[i * 3 + 1] / 10);
    return ys;
  };
  for (const [[a, b], [ya, yb]] of [[PASSAGE.inner, PASSAGE.innerEaves], [PASSAGE.outer, PASSAGE.outerEaves], ...BARE_WALLS.map(([a, b, , tops]) => [[a, b], tops] as const)] as const) {
    expect(at(a)).toContain(ya); expect(at(b)).toContain(yb);
  }
});

it.each([0, 1])('nádrž v rajském dvoře zakrývá v LOD%i celou vodu z OSM 428978218 a je vidět shora', lod => {
  const site = TOWERS.find(t => t.key === 'strahovMonastery')!, c = Math.cos(site.a), s = Math.sin(site.a);
  const { p } = decodeBase(readFileSync(new URL('../../public/data/world/base.bin', import.meta.url))).water.find(w => w.id === 428978218)!;
  const osm = Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);
  expect(osm).toHaveLength(4);
  const kit = new TowerKit(); kit.lod = lod; strahovMonastery(kit); kit.group.updateMatrixWorld(true);
  for (const [X, Z] of osm) {
    const dx = X - site.c[0], dz = Z - site.c[1], x = dx * c + dz * s, z = -dx * s + dz * c;
    const hit = new Raycaster(new Vector3(x, 60, z), new Vector3(0, -1, 0)).intersectObjects(kit.group.children)[0];
    expect(hit?.point.y).toBeGreaterThan(POND.water - 0.01);
    expect(hit?.point.y).toBeLessThan(POND.top + 0.01);
  }
  const middle = new Raycaster(new Vector3(-14, 60, 8), new Vector3(0, -1, 0)).intersectObjects(kit.group.children)[0];
  expect(middle?.point.y).toBeCloseTo(POND.water, 2);
});

it.each([0, 1])('mezi střechou nízkého přístavku a vysokým křídlem není v LOD%i štěrbina', lod => {
  const kit = new TowerKit(); kit.lod = lod; strahovMonastery(kit); kit.group.updateMatrixWorld(true);
  // u okraje listu IPR (z −6,4 až −6,28) po půl centimetru, tam zůstávala vlasová mezera
  const rows = [-7, -6.8, -6.6, ...Array.from({ length: 40 }, (_, i) => -6.45 + i * 0.005), -6.2, -6, -5.8, -5.6, -5.4, -5.2, -5, -4.8, -4.6];
  for (let x = 8.3; x < 17.79; x += 0.45) for (const z of rows) {
    const hit = new Raycaster(new Vector3(x, 60, z), new Vector3(0, -1, 0)).intersectObjects(kit.group.children)[0];
    expect(hit?.point.y ?? -9, `${x} ${z}`).toBeGreaterThan(5.1);
  }
});

it('hladina nádrže zblízka u obruby plynule tmavne a barvy se dostanou do dávky památek', () => {
  const levels = [0, 1].map(lod => { const kit = new TowerKit(); kit.lod = lod; strahovMonastery(kit); return kit.group; });
  const got: BufferGeometry[] = [];
  vi.spyOn(ColorBatch.prototype, 'addGeometry').mockImplementation(function (g: BufferGeometry) { got.push(g); return got.length - 1; });
  vi.spyOn(ColorBatch.prototype, 'addInstance').mockReturnValue(0); vi.spyOn(ColorBatch.prototype, 'setVisible').mockReturnValue(undefined);
  try { new LandmarkBatches(new Group()).add(levels[0], [levels[1]]); } finally { vi.restoreAllMocks(); }
  // odstíny vrcholů v rovině hladiny, jejichž barva je násobkem barvy vody
  const water = new Color('#495a63'), n = POND.outer.length;
  const cx = POND.outer.reduce((a, [x]) => a + x, 0) / n, cz = POND.outer.reduce((a, [, z]) => a + z, 0) / n;
  const shades = got.map(g => {
    const p = g.attributes.position, c = g.attributes.color, out: { r: number; f: number }[] = [];
    for (let i = 0; i < p.count; i++) {
      const f = c.getX(i) / water.r;
      if (Math.abs(p.getY(i) - POND.water) < 1e-3 && Math.abs(c.getY(i) - water.g * f) < 1e-4 && Math.abs(c.getZ(i) - water.b * f) < 1e-4) out.push({ r: Math.hypot(p.getX(i) - cx, p.getZ(i) - cz), f });
    }
    return out;
  }).filter(v => v.length);
  expect(shades).toHaveLength(2);
  const [near, far] = shades, reach = Math.max(...near.map(v => v.r));
  for (const { r, f } of near) expect(f).toBeCloseTo(r > reach - 1.8 ? 0.4 : 1, 3);
  expect(new Set(near.map(v => v.f.toFixed(2)))).toEqual(new Set(['0.40', '1.00']));
  for (const { f } of far) expect(f).toBeCloseTo(0.853, 3);
});

it('obruba nádrže zastaví hráče a pod hladinou není volné místo', () => {
  const site = TOWERS.find(t => t.key === 'strahovMonastery')!, c = Math.cos(site.a), s = Math.sin(site.a);
  const kit = new TowerKit(); strahovMonastery(kit);
  const collision = new Collision(
    { bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: () => 0, water: { pool: () => 0 } } as never,
    { walls: [], deckAt: () => null } as never, [],
  );
  addStrahovCollision(collision, site, kit, 0);
  const world = (x: number, z: number): [number, number] => [site.c[0] + x * c - z * s, site.c[1] + x * s + z * c];
  const n = POND.outer.length, cx = POND.outer.reduce((a, [x]) => a + x, 0) / n, cz = POND.outer.reduce((a, [, z]) => a + z, 0) / n;
  POND.outer.forEach(([x, z], i) => {
    const [x1, z1] = POND.outer[(i + 1) % n], mx = (x + x1) / 2, mz = (z + z1) / 2, d = Math.hypot(mx - cx, mz - cz);
    const at = (out: number) => world(mx + (mx - cx) / d * out, mz + (mz - cz) / d * out);
    expect(collision.resolve(...at(0.2), 0.35, 0).hit).toBe(true);
    expect(collision.resolve(...at(1), 0.35, 0).hit).toBe(false);
    expect(collision.inside(...at(1), 0.5)).toBe(false);
  });
  expect(collision.inside(...world(cx, cz), 0.5)).toBe(true);
  expect(collision.freeSpot(...world(cx, cz), 0.35, 0)).toBeNull();
  // nad obrubou kolize končí, nesahá do 2,2 m
  expect(collision.inside(...world(cx, cz), POND.top + 0.1)).toBe(false);
  // průchod rajským dvorem mezi nádrží a východní zdí ambitu je volný pro chodce i auto
  const [ax, az] = [-2264.83, 138.07], [bx, bz] = [-2262.56, 149.85];
  for (let i = 0; i <= 40; i++) {
    const px = ax + (bx - ax) * i / 40, pz = az + (bz - az) * i / 40;
    expect(collision.resolve(px, pz, 0.35, 0).hit).toBe(false);
    expect(collision.resolve(px, pz, 1.0, 0).hit).toBe(false);
  }
});
