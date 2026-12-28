// Kolize města v Rapieru (#1347): části 64 m proti původnímu oknu, skutečný Rapier a skutečná Collision.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as RAPIER from '@dimforge/rapier3d-compat';
import { Collision, type Seg } from '../../src/world/Collision';
import { CityColliders } from '../../src/physics/CityColliders';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { CHUNK, chunkDistance, chunksAround, clipToChunk, wallMesh } from '../../src/physics/cityChunks';

const seg = (ax: number, az: number, bx: number, bz: number, base = 0, top = 8): Seg => ({ ax, az, bx, bz, base, top, id: 1 });
const slope = (x: number, z: number) => x * 0.03 + Math.sin(z / 20);

function setup(o: { deck?: (x: number, z: number) => number | null; height?: (x: number, z: number) => number } = {}) {
  const col = new Collision({ bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: o.height ?? (() => 0), water: { pool: () => 0 } } as never,
    { walls: [], deckAt: o.deck ?? (() => null) } as never);
  const core = new PhysicsWorld(() => true);
  return core.load().then(() => ({ col, core, city: new CityColliders(core, () => col) }));
}
/** dost snímků na všechny části okolí */
const settle = (city: CityColliders, x = 0, y = 0, z = 0) => { for (let i = 0; i < 250; i++) city.update(x, y, z, 2); };
function ball(core: PhysicsWorld, x: number, y: number, z: number, vx = 0, r = 0.11) {
  const b = core.world!.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinvel(vx, 0, 0));
  core.world!.createCollider(RAPIER.ColliderDesc.ball(r).setMass(0.45), b);
  return b;
}

beforeAll(() => RAPIER.init());

describe('části města', () => {
  it('vybírá části podle vzdálenosti a pokrývá celé okolí', () => {
    const near = chunksAround(10, 10, 36);
    expect(near[0]).toMatchObject({ ix: 0, iz: 0, d: 0 });
    expect(near.map((c) => c.ix + ',' + c.iz).sort()).toEqual(['-1,-1', '-1,0', '0,-1', '0,0']);
    expect(chunkDistance(1, 0, 10, 10)).toBe(CHUNK - 10);
  });

  it('dlouhá stěna se rozdělí mezi části beze zbytku', () => {
    const s = seg(-100, 5, 200, 35);
    let len = 0;
    for (let ix = -3; ix <= 4; ix++) for (let iz = -1; iz <= 1; iz++) { const c = clipToChunk(s, ix, iz); if (c) len += Math.hypot(c[2] - c[0], c[3] - c[1]); }
    expect(len).toBeCloseTo(Math.hypot(300, 30), 6);
    expect(clipToChunk(seg(64, 1, 64, 9), 0, 0)).toBeNull(); // stěna na hranici patří jen jedné části
    expect(clipToChunk(seg(64, 1, 64, 9), 1, 0)).not.toBeNull();
  });

  it('síť stěny je uzavřený hranol orientovaný ven', () => {
    const m = wallMesh([seg(2, 3, 12, 8, 1, 5)], 0, 0)!;
    let volume = 0;
    const p = (i: number) => m.vertices.subarray(m.indices[i] * 3, m.indices[i] * 3 + 3);
    for (let i = 0; i < m.indices.length; i += 3) {
      const [a, b, c] = [p(i), p(i + 1), p(i + 2)];
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    expect(volume).toBeCloseTo(Math.hypot(10, 5) * 0.4 * 4, 3);
  });
});

describe('CityColliders', () => {
  it('staví nejvýš jednu část za snímek a do té doby platí původní okno', async () => {
    const { city } = await setup();
    for (let i = 0; i < 8; i++) { city.update(0, 0, 0, 2); expect(city.stats.builds).toBe(0); }
    city.update(0, 0, 0, 2);
    expect([city.stats.builds, city.stats.mode]).toEqual([1, 'window']);
    let last = 1;
    for (let i = 0; i < 200; i++) { city.update(0, 0, 0, 2); expect(city.stats.builds - last).toBeLessThanOrEqual(1); last = city.stats.builds; }
    expect(city.stats.mode).toBe('chunks');
  });

  it('bez rozpočtu čeká, ale stavba se nezastaví', async () => {
    const { city } = await setup();
    for (let i = 0; i < 12; i++) city.update(0, 0, 0, 0.5);
    expect(city.stats.builds).toBe(0);
    for (let i = 0; i < 500; i++) city.update(0, 0, 0, 0.5);
    expect(city.stats.mode).toBe('chunks');
  });

  it('zem odpovídá hře i na hranici částí', async () => {
    const { city, core } = await setup({ height: slope });
    settle(city);
    core.world!.step();
    for (const [x, z] of [[0, 0], [0.01, 13], [-0.01, 13], [-20, 0], [31, -30], [12.3, 0.02]]) {
      const hit = core.world!.castRay(new RAPIER.Ray({ x, y: 30, z }, { x: 0, y: -1, z: 0 }), 60, true)!;
      expect(30 - hit.timeOfImpact).toBeCloseTo(slope(x, z), 1);
    }
  });

  it.each([1, -1])('výstup přes šikmý parapet závisí na výšce v průsečíku (směr %s)', async (dir) => {
    const { col } = await setup();
    const a = 5 - 2 * dir, b = 5 + 2 * dir;
    col.addSegs('most', [{ ...seg(5, -20 * dir, 5, 20 * dir, a, a + 1.24), endBase: b, topB: b + 1.24, deckGuard: true }]);
    const blocked = (z: number, y: number) => col.blocksExit({ x: 4, y, z }, { x: 6, y, z });
    expect(blocked(-18, 3.2)).toBe(true);
    expect(blocked(-18, 5)).toBe(false);
    expect(blocked(18, 3.2)).toBe(false);
    expect(blocked(18, 6.8)).toBe(true);
  });

  it.each([true, false])('zábradlí sleduje sklon i přes hranici částí (části %s)', async (chunks) => {
    const { city, core, col } = await setup();
    city.chunksEnabled = chunks;
    col.addSegs('most', [{ ...seg(5, -20, 5, 20, 3, 4.24), endBase: 7, topB: 8.24, deckGuard: true }]);
    settle(city);
    core.world!.step();
    for (const z of [-18, -0.01, 0.01, 18]) {
      expect(col.resolve(4.9, z, 0.35, 5 + z / 10).hit).toBe(true);
      expect(col.resolve(4.9, z, 0.35, 6.5 + z / 10).hit).toBe(false);
      const hit = core.world!.castRay(new RAPIER.Ray({ x: 5, y: 12, z }, { x: 0, y: -1, z: 0 }), 15, true)!;
      expect(12 - hit.timeOfImpact).toBeCloseTo(6.24 + z / 10, 3);
    }
  });

  it.each([true, false])('předmět neproletí stěnou ani rychle (části %s)', async (chunks) => {
    const { city, core, col } = await setup();
    city.chunksEnabled = chunks;
    col.addSegs('dum', [seg(10, -20, 10, 20)]);
    settle(city);
    for (const v of [4, 8, 12, 20]) {
      const b = ball(core, 5, 1, v - 10, v);
      for (let i = 0; i < 120; i++) core.step(1 / 60);
      expect(b.translation().x).toBeLessThan(10);
      expect(b.translation().y).toBeCloseTo(0.11, 1);
    }
  });

  it('nová stěna nepřestaví zem ani jiné části, tiše odebraná zmizí po posunu', async () => {
    const { city, core, col } = await setup();
    settle(city, 32, 0, 32); // posun o 11 m odsud nepřidá další části
    const before = city.stats.builds;
    col.addSegs('stanek', [seg(5, 20, 9, 20)]);
    const ground = vi.spyOn(col, 'groundAt');
    settle(city, 43, 0, 32);
    expect(city.stats.builds).toBe(before);
    expect(ground.mock.calls.length).toBeLessThan(250 + 2 * 22 * 22 + 1); // výška pod hráčem a jediná část
    const wall = () => core.world!.castRay(new RAPIER.Ray({ x: 7, y: 1, z: 10 }, { x: 0, y: 0, z: 1 }), 15, true);
    core.world!.step();
    expect(wall()!.timeOfImpact).toBeCloseTo(9.8, 3);
    col.removeTile('stanek');
    settle(city, 32, 0, 32);
    core.world!.step();
    expect(wall()).toBeNull();
    expect([city.stats.builds, core.world!.colliders.len()]).toEqual([before, city.count]);
  });

  it('parkující auta přibývají a mizí: stěny sedí s mřížkou a dávky se nerozdrobí', async () => {
    const { city, core, col } = await setup();
    settle(city, 32, 0, 32);
    const base = core.world!.colliders.len();
    for (let k = 0; k < 40; k++) {
      col.addSegs('auto' + k, [seg(2 + k, 20, 2 + k, 24), seg(2 + k, 24, 2.5 + k, 24)]);
      if (k >= 10) col.removeTile('auto' + (k - 10));
      settle(city, k % 2 ? 32 : 43, 0, 32);
    }
    core.world!.step();
    const at = (x: number) => core.world!.castRay(new RAPIER.Ray({ x: x - 0.5, y: 1, z: 22 }, { x: 1, y: 0, z: 0 }), 0.6, true);
    for (let k = 0; k < 40; k++) expect(!!at(2 + k)).toBe(k >= 30);
    expect(core.world!.colliders.len() - base).toBeLessThanOrEqual(3);
  });

  it('pohyblivá překážka (loď) nevynutí nové výšky země, stálá stěna ano', async () => {
    const { city, col } = await setup();
    settle(city, 32, 0, 32);
    const ground = vi.spyOn(col, 'groundAt');
    col.addSegs('loď', [seg(5, 20, 9, 20)], true);
    settle(city, 43, 0, 32);
    expect(ground.mock.calls.length).toBeLessThan(260); // jen výška pod hráčem
    ground.mockClear();
    col.addSegs('stánek', [seg(5, 20, 9, 20)]);
    settle(city, 32, 0, 32);
    expect(ground.mock.calls.length).toBeGreaterThan(22 * 22);
  });

  it('po výměně dlaždice se výšky vezmou znovu', async () => {
    let h = 0;
    const { city, core } = await setup({ height: () => h });
    settle(city); h = 1.5; city.invalidate(-100, -100, 100, 100); settle(city); core.world!.step();
    expect(30 - core.world!.castRay(new RAPIER.Ray({ x: 5, y: 30, z: 5 }, { x: 0, y: -1, z: 0 }), 60, true)!.timeOfImpact).toBeCloseTo(1.5, 2);
  });

  it('u mostu a na střeše platí původní okno, dál od nich zase části', async () => {
    const { city, core } = await setup({ deck: (x) => x > 130 && x < 140 ? 6 : null });
    settle(city);
    expect(city.stats.mode).toBe('chunks');
    settle(city, 120);
    expect(city.stats.mode).toBe('window');
    settle(city);
    expect(city.stats.mode).toBe('chunks');
    city.update(0, 9, 0, 2);
    expect(city.stats.mode).toBe('window');
    settle(city);
    expect(city.stats.mode).toBe('chunks');
    expect(core.world!.colliders.len()).toBe(city.count);
  });

  it('okno se po posunu staví po krocích, dosavadní platí až do výměny', async () => {
    const { city, core, col } = await setup({ height: slope });
    city.chunksEnabled = false;
    col.addSegs('dum', Array.from({ length: 150 }, (_, i) => seg(20 + (i % 15), 10 + Math.floor(i / 15), 20.5 + (i % 15), 10 + Math.floor(i / 15))));
    city.update(0, 0, 0, 2);
    expect(core.world!.colliders.len()).toBe(151); // první okno hned celé
    col.addSegs('novy', Array.from({ length: 150 }, (_, i) => seg(-30 + (i % 15), 10 + Math.floor(i / 15), -29.5 + (i % 15), 10 + Math.floor(i / 15))));
    const ground = vi.spyOn(col, 'groundAt');
    let frames = 0;
    for (; city.center.x !== 11; frames++) {
      ground.mockClear();
      expect(frames).toBeLessThan(20);
      city.update(11, 0, 0, 2);
      expect(ground.mock.calls.length).toBeLessThanOrEqual(125);
    }
    expect(frames).toBe(8);
    expect(core.world!.colliders.len()).toBe(city.count);
    core.world!.step();
    expect(core.world!.castRay(new RAPIER.Ray({ x: -29.75, y: 1, z: 5 }, { x: 0, y: 0, z: 1 }), 15, true)).not.toBeNull();
    city.update(300, 0, 0, 2); // teleport: hned
    expect(city.center.x).toBe(300);
    expect(core.world!.colliders.len()).toBe(city.count);
  });

  it('po refresh se okno obnoví po krocích i bez posunu', async () => {
    const { city, core, col } = await setup();
    city.chunksEnabled = false;
    city.update(0, 0, 0, 2);
    col.addSegs('auto', [seg(5, 5, 9, 5)]);
    city.update(0, 0, 0, 2);
    expect(core.world!.colliders.len()).toBe(1);
    city.refresh();
    let frames = 0;
    do { city.update(0, 0, 0, 2); frames++; } while (core.world!.colliders.len() < 2 && frames < 20);
    expect(frames).toBeGreaterThan(3);
    expect(core.world!.colliders.len()).toBe(city.count);
  });

  it('před mostem platí části, dokud okno není celé', async () => {
    const { city, core } = await setup({ deck: (x) => x > 130 && x < 140 ? 6 : null });
    settle(city);
    let x = 0, waited = 0;
    while (city.stats.mode === 'chunks') {
      city.update(x += 0.33, 0, 0, 2);
      if ((city as unknown as { pending: unknown }).pending) waited++;
      // zem pod hráčem je v enginu po celou dobu přestavby
      core.world!.step();
      expect(core.world!.castRay(new RAPIER.Ray({ x, y: 30, z: 0 }, { x: 0, y: -1, z: 0 }), 60, true)).not.toBeNull();
      expect(x).toBeLessThan(120);
    }
    expect(waited).toBeGreaterThan(3);
    settle(city); // zpátky u částí nic rozestavěného nezbylo
    expect([city.stats.mode, core.world!.colliders.len()]).toEqual(['chunks', city.count]);
  });

  it('vypínač uklidí části a dlouhá jízda nehromadí kolidery', async () => {
    const { city, core, col } = await setup();
    col.addSegs('ulice', Array.from({ length: 80 }, (_, i) => seg(i * 10 - 400, 12, i * 10 - 392, 12)));
    let most = 0;
    for (let k = 0; k < 4; k++) for (let x = -300; x <= 300; x += 0.6) { city.update(k % 2 ? -x : x, 0, 0, 2); most = Math.max(most, core.world!.colliders.len()); }
    expect(most).toBeLessThan(60);
    expect(city.stats.mode).toBe('chunks');
    city.chunksEnabled = false;
    city.update(300, 0, 0, 2);
    expect([city.stats.chunks, city.stats.mode]).toEqual([0, 'window']);
    expect(core.world!.colliders.len()).toBe(city.count);
  });

  it('svět udělá nejvýš tři kroky za snímek a zbytek času zahodí', async () => {
    const { core } = await setup();
    expect([core.step(1 / 60 + 1e-9), core.step(1), core.step(0.001)]).toEqual([1, 3, 0]);
  });
});
