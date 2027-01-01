import { preparedTest } from '../lib/preparedTest';
import { areaOf, worldNear } from '../lib/worldNear';
import { readFileSync } from 'node:fs';
import { Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges, RAMP_SLOPE } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { QUAY_STEPS } from '../../src/data/quaySteps';
import { prepareJiraskuv } from '../../src/world/jiraskuvBridge';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
const water = new RiverMask(world.water, readRiver(), world.bbox);
const terrain = new Terrain(grid, world.bbox, water, 1);
const bridges = new Bridges(world, terrain);
const collision = new Collision(terrain, bridges);
const roads = [...world.bridges, ...decodeTile(read('world/t_-2_2.bin')).roads];
type Point = [number, number];

// Záporné číslo pro průchod proti směru OSM. Oříznout dlouhé osy na oblast předmostí.
function route(ids: number[]) {
  const points: Point[] = [];
  for (const id of ids) {
    const { p } = roads.find(w => w.id === Math.abs(id))!;
    const path = Array.from({ length: p.length / 2 }, (_, i): Point => [p[2 * i], p[2 * i + 1]]);
    if (id < 0) path.reverse();
    for (let i = 1; i < path.length; i++) {
      const [x, z] = path[i - 1], [bx, bz] = path[i];
      // Na schodech vzorkujeme po menších krocích, aby sonda měřila jednotlivé stupně.
      const interval = QUAY_STEPS.has(Math.abs(id)) ? 0.2 : 0.5;
      const n = Math.ceil(Math.hypot(bx - x, bz - z) / interval);
      for (let j = 0; j <= n; j++) {
        const px = x + (bx - x) * j / n, pz = z + (bz - z) * j / n;
        if (px >= -715 && pz >= 1262 && pz <= 1350) points.push([px, pz]);
      }
    }
  }
  return points;
}

const drive = [
  [923428376, 476039103, 493045106, 997236200, 1112129282, 476039093],
  [171671978, 1112129283, 997236199, 476039105, 476039106, 1379152221, 27248716, 476039110],
  [518100744, 203160838, 133330970, 997236200],
  [476039105, 172911472, 1059824988, 130165218],
];
const walk = [
  [133330974, -493045104, -133330978, -1414327920, 1393111539],
  [1159493902, -1133112135, -1414327921, 1453723596, 555781238],
  [923428385, 923428382, 555781237, 923428383],
  [923428393, 923428391, 133330972, 923428394],
  [87249741, -335571834],
];

function ray(x: number, z: number, y: number, dy: number) {
  return new Raycaster(new Vector3(x, y, z), new Vector3(0, dy, 0), 0, 15)
    .intersectObject(bridges.group, true)[0]?.point.y;
}

describe('Jiráskův most · pravobřežní předmostí', () => {
  it('udrží značení nad deskou, v obou ústích a do 140 trojúhelníků', () => {
    const head = prepareJiraskuv(world, terrain)!;
    const positions = head.markings.getAttribute('position');
    const normals = head.markings.getAttribute('normal');
    expect(positions.count / 3).toBeGreaterThan(0);
    expect(positions.count / 3).toBeLessThanOrEqual(140);
    let north = false, south = false;
    for (let i = 0; i < positions.count; i += 3) {
      const x = (positions.getX(i) + positions.getX(i + 1) + positions.getX(i + 2)) / 3;
      const y = (positions.getY(i) + positions.getY(i + 1) + positions.getY(i + 2)) / 3;
      const z = (positions.getZ(i) + positions.getZ(i + 1) + positions.getZ(i + 2)) / 3;
      const deck = head.deckAt(x, z);
      expect(deck, `${x}, ${z}`).not.toBeNull();
      expect(y - deck!, `${x}, ${z}`).toBeGreaterThan(0);
      expect(y - deck!, `${x}, ${z}`).toBeLessThan(0.04);
      expect(normals.getY(i)).toBeGreaterThan(0.9);
      if (x > -545 && z < 1290) north = true;
      if (x > -545 && z > 1325) south = true;
    }
    expect([north, south]).toEqual([true, true]);
  });

  it('propojí vozovky, oba nájezdy, chodníky i přechody v obou směrech', () => {
    for (const ids of [...drive, ...walk]) {
      const car = drive.includes(ids), points = route(ids);
      for (const path of [points, [...points].reverse()]) {
        let y = Infinity;
        for (const [x, z] of path) {
          const g = collision.groundAt(x, z, y);
          const where = ids[0] + ' @ ' + x + ', ' + z;
          expect(g.water || collision.resolve(x, z, car ? 1 : 0.35, g.y).hit, where).toBe(false);
          if (y !== Infinity) expect(Math.abs(g.y - y), where).toBeLessThan(car ? 0.13 : 0.16);
          y = g.y;
        }
      }
    }
    for (const ids of [[133330970, 997236200], [172911472, 1059824988]]) {
      const path = route(ids);
      for (let i = 1; i < path.length; i++) {
        const [x, z] = path[i - 1], [bx, bz] = path[i];
        const dy = bridges.deckAt(x, z)! - bridges.deckAt(bx, bz)!;
        expect(Math.abs(dy)).toBeLessThanOrEqual(RAMP_SLOPE * Math.hypot(x - bx, z - bz) + 1e-6);
      }
    }
  });

  it('na vnitřní straně horní podesty kryje kolizi viditelné madlo', () => {
    const z = 1269.59, edgeX = -531.778;
    const floor = collision.feetAt(edgeX - .08, z);
    expect(collision.resolve(edgeX - .08, z, .35, floor, 1.8).hit).toBe(true);
    expect(collision.resolve(edgeX - .45, z, .35, floor, 1.8).hit).toBe(false);
    const across = new Raycaster(new Vector3(edgeX - .4, floor + .97, z), new Vector3(1, 0, 0), 0, .8);
    expect(across.intersectObject(bridges.group, true)[0]?.point.x).toBeCloseTo(edgeX, 0);
  });

  it('použije kóty DTM nad řekou a shodný povrch obrazu a kolize i v místě rozvětvení', () => {
    const crossingHeight = bridges.roadDeckAt(-539.2, 1289.8, 133330970);
    expect(crossingHeight).not.toBeNull();
    expect(crossingHeight).toBeCloseTo(bridges.deckAt(-539.2, 1289.8)!, 5);
    expect(bridges.roadDeckAt(-539.2, 1289.8, 138244927)).toBeNull();
    for (const [x, z, h] of [[-642, 1313, 195.56], [-592, 1309, 195.70]]) {
      expect(bridges.deckAt(x, z)! + grid.waterLevelAsl).toBeCloseTo(h, 1);
    }
    for (const [x, z] of [[-702, 1326], [-640, 1310], [-584.1, 1296.9], [-556.1, 1309.7],
      [-550, 1317], [-539.2, 1289.8], [-545.1, 1322.4], [-542.2, 1284.1]]) {
      const y = bridges.deckAt(x, z)!;
      expect(y).not.toBeNull();
      // První zásah smí být barva 18 mm nad asfaltem; nosná plocha se nemění.
      const hits = new Raycaster(new Vector3(x, y + 2, z), new Vector3(0, -1, 0), 0, 15)
        .intersectObject(bridges.group, true);
      expect(hits.some(hit => Math.abs(hit.point.y - y) < 0.0005)).toBe(true);
    }
  });

  it('nepřetáhne chodce z náplavky na most a zachová průplav mezi pilíři', () => {
    for (const [x, z] of route([138244927])) {
      const y = terrain.heightAt(x, z);
      expect(collision.groundAt(x, z, y).bridge).toBe(false);
      expect(collision.resolve(x, z, 0.35, y).hit).toBe(false);
      const h = bridges.deckAt(x, z);
      if (h !== null) expect(h - 1.4 - y).toBeGreaterThan(2);
    }
    for (const x of [-668, -634, -600]) for (let z = 1285; z <= 1350; z++) {
      const level = terrain.waterLevelAt(x, z);
      expect(collision.groundAt(x, z, level).water).toBe(true);
      expect(collision.resolve(x, z, 2, level, 4.5).hit).toBe(false);
      const h = bridges.deckAt(x, z);
      if (h !== null) expect(h - 1.4 - level).toBeGreaterThan(5);
    }
    expect(ray(-550, 1305, terrain.heightAt(-550, 1305), 1)).toBeCloseTo(bridges.deckAt(-550, 1305)! - 1.4, 3);
  });

  preparedTest('při neúplných nebo změněných datech nechá původní pásy i na opačné rampě', 2, function* () {
    const changed = { ...world, bridges: world.bridges.map(w => w.id === 133330978 ? { ...w, w: 3 } : w) };
    const missing = { ...world, bridges: world.bridges.filter(w => w.id !== 133330974) };
    expect(prepareJiraskuv(changed, terrain)).toBeNull();
    expect(prepareJiraskuv(missing, terrain)).toBeNull();
    const wrongGround = Object.create(terrain) as Terrain;
    wrongGround.heightAt = () => 0;
    expect(prepareJiraskuv(world, wrongGround)).toBeNull();
    yield;
    // Mosty celé Prahy trvají v CI kolem 5 s, náhradní pásy potřebují jen okolí obou předmostí.
    const fallback = new Bridges(worldNear(changed, areaOf([...[...drive, ...walk].flatMap(route).flat(), -642, 1313])), terrain);
    yield;
    expect(fallback.deckAt(-642, 1313)! + grid.waterLevelAsl).toBeCloseTo(194.2, 2);
    const step = (b: Bridges) => {
      const heights = route([172911472, 1059824988]).map(([x, z]) => b.deckAt(x, z)!);
      return Math.max(...heights.slice(1).map((y, i) => Math.abs(y - heights[i])));
    };
    expect(step(fallback)).toBeGreaterThan(2);
    expect(step(bridges)).toBeLessThan(0.06);
  });
});
