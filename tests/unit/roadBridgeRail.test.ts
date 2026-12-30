// Zábradlí velkých silničních mostů: Nuselský most a svodidla, s vydanými daty mostů.
import { readFileSync } from 'node:fs';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { addVltavskaRampRail, Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { addHighwayGuard, addNusleFence, isHighwayRail, isNusleRail, nusleCrownEnds, railTriangles } from '../../src/world/roadBridgeRail';
import { Terrain } from '../../src/world/Terrain';
import { areaOf, worldNear } from '../lib/worldNear';
import { readRiver } from '../../tools/lib/river-files.mjs';

const alongX = { ax: 0, az: 0, bx: 20, bz: 0, ha: 10, hb: 10.4, hw: 8 };

const hits = (geos: BufferGeometry[], origin: Vector3, dir: Vector3) => {
  const ray = new Raycaster(origin, dir.clone().normalize());
  return geos.some((g) => ray.intersectObject(new Mesh(g, new MeshBasicMaterial()), false).length > 0);
};

describe('zábradlí silničních mostů', () => {
  it('pozná Nuselský most i jeho cyklostezky a svodidla jen u vyjmenovaných mostů', () => {
    expect(isNusleRail('Nuselský most', 4083705)).toBe(true);
    expect(isNusleRail(undefined, 118243395)).toBe(true);
    expect(isNusleRail('Karlův most', 4053134)).toBe(false);
    expect(isHighwayRail('Jižní spojka')).toBe(true);
    expect(isHighwayRail('Barrandovský most')).toBe(true);
    expect(isHighwayRail('Hlávkův most')).toBe(false);
    expect(isHighwayRail(undefined)).toBe(false);
  });

  it('vratná rampa u Vltavské má sokl, madlo a mezeru mezi sloupky i ve sklonu', () => {
    const geos: BufferGeometry[] = [];
    addVltavskaRampRail(geos, alongX, 0.1, 0.9, 7.75);
    for (const x of [3, 10, 17]) {
      const base = 10 + 0.02 * x;
      const test = (height: number) => hits(geos, new Vector3(x, base + height, -5), new Vector3(0, 0, -1));
      expect(test(0.35)).toBe(true);
      expect(test(0.74)).toBe(false);
      expect(test(0.94)).toBe(true);
    }
    expect(railTriangles(geos)).toBe(96);
  });

  it('zábrana Nuselského mostu je vyšší než 2,5 m a mezi sloupky jí projde paprsek', () => {
    const geos: BufferGeometry[] = [];
    addNusleFence(geos, alongX, 7.75);
    expect(railTriangles(geos)).toBeGreaterThan(80);
    expect(railTriangles(geos)).toBeLessThan(900);
    let top = -Infinity;
    for (const g of geos) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
    }
    expect(top).toBeGreaterThan(12.5);
    // sideWall/railBox: kladné odsazení u osy +x leží na záporném z
    expect(hits(geos, new Vector3(10, 11.5, -6.2), new Vector3(0, 0, -1))).toBe(true);
    expect(hits(geos, new Vector3(11, 11.5, -6.2), new Vector3(0, 0, -1))).toBe(false);
  });

  it('šikmý vršek Nuselského mostu sahá od sloupku k hornímu madlu do 3 cm', () => {
    const geos: BufferGeometry[] = [];
    addNusleFence(geos, alongX, 7.75);
    const { from, to } = nusleCrownEnds(alongX, 7.75, 0.5);
    const near = (p: [number, number, number]) => geos.some((g) => {
      const a = g.getAttribute('position');
      for (let i = 0; i < a.count; i++) if (Math.hypot(a.getX(i) - p[0], a.getY(i) - p[1], a.getZ(i) - p[2]) <= 0.03) return true;
      return false;
    });
    expect(near(from)).toBe(true);
    expect(near(to)).toBe(true);
    const deck = alongX.ha + (alongX.hb - alongX.ha) * 0.5;
    expect(from[1] - deck).toBeCloseTo(2.18, 5);
    expect(to[1] - deck).toBeCloseTo(2.72, 5);
  });

  it('svodidlo má pás kolem 0,6 m a sloupky, mezi nimi je vidět', () => {
    const geos: BufferGeometry[] = [];
    addHighwayGuard(geos, alongX, 7.75);
    expect(railTriangles(geos)).toBeLessThan(400);
    expect(hits(geos, new Vector3(10, 10.61, -6.2), new Vector3(0, 0, -1))).toBe(true);
    expect(hits(geos, new Vector3(11, 10.3, -6.2), new Vector3(0, 0, -1))).toBe(false);
  });
});

describe('zábradlí ve vydaných datech', () => {
  const data = (file: string) => readFileSync('public/data/' + file);
  const world = decodeBase(data('world/base.bin'));
  const terrain = new Terrain(decodeTerrain(data('terrain.bin')), world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);

  it('na Nuselském mostě nestojí plná stěna a zábradlí drží kolizi', () => {
    const ways = world.bridges.filter((r) => r.id === 4083705 || r.id === 115927375 || r.id === 118243395 || r.id === 118243400);
    const bridges = new Bridges(worldNear(world, areaOf(ways.flatMap((r) => [...r.p]))), terrain);
    const x = 637.3, z = 2320, deck = bridges.deckAt(x, z);
    expect(deck).not.toBeNull();
    const mesh = bridges.group.getObjectByName('bridges')!;
    mesh.updateMatrixWorld(true);
    const through = new Raycaster(new Vector3(x, deck! + 1.5, z), new Vector3(-1, 0, 0), 0, 4).intersectObject(mesh, true);
    expect(through.length).toBe(0);
    expect(bridges.parapets.some((e) => Math.hypot((e.ax + e.bx) / 2 - x, (e.az + e.bz) / 2 - z) < 8)).toBe(true);
    expect(bridges.deckGuards.length).toBeGreaterThan(10);
    const collision = new Collision(terrain, bridges);
    let px = x, pz = z, blocked = false;
    for (let i = 0; i < 50; i++) {
      const step = collision.resolve(px - 0.25, pz, 0.35, deck! + 0.9);
      if (step.hit) blocked = true;
      px = step.x; pz = step.z;
    }
    expect(blocked).toBe(true);
    expect(collision.groundAt(px, pz, deck! + 0.9).bridge).toBe(true);
  });

  it('svodidlo 5. května nestaví sloupky, které by prorazily sousední vozovku', () => {
    const ways = world.bridges.filter((r) => r.name === '5. května');
    const bridges = new Bridges(worldNear(world, areaOf(ways.flatMap((r) => [...r.p])), 250), terrain);
    const mesh = bridges.group.getObjectByName('bridges')!;
    mesh.updateMatrixWorld(true);
    const x = 3023, z = 4986, deck = bridges.deckAt(x, z);
    expect(deck).not.toBeNull();
    const up = new Raycaster(new Vector3(x, deck! - 0.2, z), new Vector3(0, 1, 0), 0, 1.2).intersectObject(mesh, true);
    expect(up.filter((h) => h.point.y > deck! + 0.12 && h.point.y < deck! + 0.9)).toEqual([]);
  });

  it('Jižní spojka u 4158, 3528 má svodidlo místo plné stěny', () => {
    const ways = world.bridges.filter((r) => r.id === 12241788 || r.id === 12241790);
    const bridges = new Bridges(worldNear(world, areaOf(ways.flatMap((r) => [...r.p]))), terrain);
    const x = 4158, z = 3528, deck = bridges.deckAt(x, z);
    expect(deck).not.toBeNull();
    const mesh = bridges.group.getObjectByName('bridges')!;
    mesh.updateMatrixWorld(true);
    const wall = new Raycaster(new Vector3(x, deck! + 1.4, z), new Vector3(1, 0, 0), 0, 20).intersectObject(mesh, true);
    expect(wall.length).toBe(0);
  });
});
