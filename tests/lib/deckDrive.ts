import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { DrawnSurface } from '../../src/roads/drawnSurface';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { worldNear, type Area } from './worldNear';

const read = (file: string) => readFileSync('public/data/' + file);

export type DeckDrive = ReturnType<typeof finishDeckDrive>;

function finishDeckDrive(
  tx: number,
  tile: ReturnType<typeof decodeTile>,
  lowerId: number,
  grid: ReturnType<typeof decodeTerrain>,
  terrain: Terrain,
  bridges: Bridges,
  collision: Collision,
  roads: RoadIndex,
) {
  const drawn = new DrawnSurface();
  const lower = tile.roads.find(r => r.id === lowerId)!;
  const geo = roads.build(tile, grid);
  drawn.set('road', geo.flatMap(part => part ? [part] : []));
  collision.setBanks('road', banksOf(geo));
  collision.setRaisedRoads('road', raisedOf(geo), { minX: tx * 500, minZ: 5000, maxX: (tx + 1) * 500, maxZ: 5500 });

  // Jedeme s minulou výškou pod koly. Výběr nejvyšší desky v každém kroku
  // by skryl jak propad dolů, tak nechtěné přichycení auta zespodu.
  function drive(points: number[], upper: boolean, reverseY?: number) {
    const line = new Polyline(points);
    for (const dir of [1, -1]) {
      let y = dir < 0 ? reverseY : undefined, step = 0, where = '';
      for (let i = 0; i <= Math.ceil(line.length / 0.25); i++) {
        const [x, z] = line.sample(dir > 0 ? i * 0.25 : line.length - i * 0.25);
        const g = collision.groundAt(x, z, y ?? (upper ? Infinity : terrain.heightAt(x, z)));
        if (!upper && g.bridge) throw Error(`Auto na mostě místo pod ním ${x}, ${z}`);
        if (y !== undefined && Math.abs(y - g.y) > step) {
          step = Math.abs(y - g.y);
          where = `${x}, ${z} z ${y} na ${g.y}`;
        }
        y = g.y;
      }
      console.log(`${points[0]} → ${points.at(-2)}, směr ${dir}, krok ${step.toFixed(3)} m, ${where}`);
      expect.soft(step, where).toBeLessThan(0.1);
    }
  }

  // Řez napříč celou vozovkou. Paprsek měří skutečný spodní líc včetně
  // přesahů sousedních desek, i když deckAt vybere vyšší z nich.
  function clearance(segment: number, start: number, end: number, minimum: number) {
    const line = new Polyline(Array.from(lower.p.slice(segment * 2, segment * 2 + 4)));
    const [cx, cz] = line.sample((start + end) / 2);
    const mesh = bridges['batch'].mesh, { index, attributes: { position } } = mesh.geometry;
    const faces: Vector3[][] = [];
    for (const { fullId } of bridges['cells']) {
      const { indexStart, indexCount } = mesh.getGeometryRangeAt(fullId)!;
      for (let i = indexStart; i < indexStart + indexCount; i += 3) {
        const k = index!.getX(i);
        if (Math.hypot(position.getX(k) - cx, position.getZ(k) - cz) > 95) continue;
        const face = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(position, index!.getX(i + j)));
        if (face.every(v => v.y > terrain.heightAt(cx, cz) + 10)) continue;
        faces.push(face);
      }
    }
    const ray = new Ray(new Vector3(), new Vector3(0, 1, 0)), hit = new Vector3();
    let room = Infinity, where = '';
    for (let off = -lower.w / 2; off <= lower.w / 2; off += 0.25) {
      let hits = 0;
      for (let s = start; s <= end; s += 0.25) {
        const [a, b, h] = line.sample(s);
        const x = a + off * Math.cos(h), z = b - off * Math.sin(h);
        const y = drawn.at(x, z, collision.groundAt(x, z, terrain.heightAt(x, z)).y);
        ray.origin.set(x, y, z);
        for (const [u, v, w] of faces) if (ray.intersectTriangle(u, v, w, true, hit)) {
          hits++;
          if (hit.y - y < room) { room = hit.y - y; where = `${x}, ${z} nad ${y}`; }
        }
      }
      expect(hits, `bez desky v odsazení ${off}`).toBeGreaterThan(0);
    }
    console.log(`OSM ${lowerId}, minimální průjezdná výška ${room.toFixed(3)} m`);
    expect.soft(room, where).toBeGreaterThan(minimum);
  }
  return { drive, clearance, bridges, tile, terrain, collision };
}

/** Příprava po krocích (každý má vlastní mez v beforeAll) pro testy, které sdílí stejnou dlaždici. */
export function prepareDeckDrive(tx: number, lowerId: number, bridgeArea?: (tile: ReturnType<typeof decodeTile>) => Area) {
  let world: ReturnType<typeof decodeBase>, grid: ReturnType<typeof decodeTerrain>;
  let terrain: Terrain, bridges: Bridges, collision: Collision, roads: RoadIndex;
  let tile: ReturnType<typeof decodeTile> | undefined;
  const loadTile = () => tile ??= decodeTile(read(`world/t_${tx}_10.bin`));
  return {
    world() {
      world = decodeBase(read('world/base.bin'));
      grid = decodeTerrain(read('terrain.bin'));
      fitStartTerrain(grid, world);
      levelStreetGround(grid);
    },
    terrain() {
      terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
    },
    bridges() {
      const area = bridgeArea?.(loadTile());
      bridges = new Bridges(area ? worldNear(world, area) : world, terrain);
    },
    roads() {
      collision = new Collision(terrain, bridges);
      roads = new RoadIndex(readRoads());
    },
    finish(): DeckDrive {
      return finishDeckDrive(tx, loadTile(), lowerId, grid, terrain, bridges, collision, roads);
    },
  };
}

export function deckDrive(tx: number, lowerId: number): DeckDrive {
  const step = prepareDeckDrive(tx, lowerId);
  step.world();
  step.terrain();
  step.bridges();
  step.roads();
  return step.finish();
}
