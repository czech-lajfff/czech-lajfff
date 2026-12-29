import { StreetLamps, modernGeometry, historicGeometry } from '../../src/city/StreetLamps';
import { stefanikTerrainJoin } from '../../src/world/stefanikTerrainJoin';
import { Transit } from '../../src/transit/Transit';
import { readFileSync } from 'node:fs';
import { type BatchedMesh, Raycaster, Vector3, Mesh, MeshBasicMaterial, DoubleSide } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { trainTrack } from '../../src/transit/railPaths';
import { mergeTransitData } from '../../src/transit/transitData';
import { vytonDeck, vytonSection, vytonWalk, vytonWires } from '../../src/world/vytonProfile';
import { vytonWalks } from '../../src/world/bridgeWalk';
import { contactHeight } from '../../src/transit/tramWireHeight';
import { Polyline, angleDiff } from '../../src/core/util';
import { sightseeingRoute } from '../../src/transit/Sightseeing';
import { cruisePaths } from '../../src/transit/Cruises';
import { ferryShape, FERRY_CLEARANCE } from '../../src/transit/ferryDuty';
import { BoatRace } from '../../src/attractions/BoatRace';

const read = (file: string) => readFileSync(`public/data/${file}`);
const world = decodeBase(read('world/base.bin'));
const heightData = decodeTerrain(read('terrain.bin'));
const terrain = new Terrain(heightData, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const bridges = new Bridges(world, terrain);
const collision = new Collision(terrain, bridges);

const ground = (x: number, z: number) => terrain.heightAt(x, z);
const body = vytonDeck(ground);
const mat = new MeshBasicMaterial({ side: DoubleSide });
const meshes = [...body.deck, ...body.masonry].map((g) => new Mesh(g, mat));
describe('Výtoň – Smíchov', () => {
  it('vede oba směry vlaků po souvislé desce', () => {
    const tr = mergeTransitData(
      JSON.parse(read('transit.json').toString()),
      JSON.parse(read('transit-osm.json').toString()),
    );
    let routes = 0;
    for (const r of tr.routes)
      if (r.mode === 'rail')
        for (const v of r.variants) {
          const p = trainTrack(r, v).p;
          let count = 0,
            step = 0,
            slope = 0,
            worst = 0,
            prev: number[] = [];
          for (let i = 2; i < p.length; i += 2) {
            const x0 = p[i - 2],
              z0 = p[i - 1],
              dx = p[i] - x0,
              dz = p[i + 1] - z0;
            if (Math.max(x0, p[i]) < -880 || Math.min(x0, p[i]) > -150) continue;
            const n = Math.ceil(Math.hypot(dx, dz) / 0.5);
            for (let j = 0; j < n; j++) {
              const x = x0 + (j * dx) / n,
                z = z0 + (j * dz) / n;
              if (x < -880 || x > -150 || Math.abs(z - vytonSection(x).z) > 10) continue;
              const h = bridges.deckAt(x, z);
              if (h === null) throw Error('Chybí kolej ' + [x, z]);
              step = Math.max(step, Math.abs(h - vytonSection(x).y));
              if (prev.length) {
                const dy = Math.abs(h - prev[2]) / Math.hypot(x - prev[0], z - prev[1]);
                if (dy > slope) {
                  slope = dy;
                  worst = x;
                }
              }
              prev = [x, z, h];
              count++;
            }
          }
          if (count) {
            expect(slope, 'X ' + worst).toBeLessThanOrEqual(0.01);
            expect(count).toBeGreaterThan(1400);
            expect(step).toBeLessThan(0.8);
            routes++;
          }
        }
    expect(routes).toBeGreaterThanOrEqual(2);
  });
  it('napojuje obě lávky i schodiště', () => {
    for (const id of vytonWalks) {
      let last: number | undefined,
        jump = 0,
        at = '';
      for (const s of vytonWalk(id, ground)) {
        const n = Math.ceil(Math.hypot(s.bx - s.ax, s.bz - s.az) / 0.05);
        for (let j = 0; j <= n; j++) {
          const x = s.ax + ((s.bx - s.ax) * j) / n,
            z = s.az + ((s.bz - s.az) * j) / n;
          const h = collision.groundAt(x, z, last ?? s.ha).y;
          if (collision.resolve(x, z, 0.3, h).hit) throw Error('Překážka ' + [id, x, z]);
          if (last !== undefined && Math.abs(h - last) > jump) {
            jump = Math.abs(h - last);
            at = [id, x, z, last, h].join(' ');
          }
          last = h;
        }
      }
      expect(jump, at).toBeLessThan(0.12);
      expect(last).toBeCloseTo(12.18, 1);
    }
  });
  it('ponechá na obou lávkách místo pro míjení a plynule sníží trolej', () => {
    for (const id of [31729914, 31729915]) {
      const s = vytonWalk(id, ground)[1];
      for (const side of [-1, 1])
        for (let i = 1; i < 2160; i++) {
          const t = side === 1 ? i / 2160 : 1 - i / 2160;
          const x = s.ax + t * (s.bx - s.ax) + side * 0.1,
            z = s.az + t * (s.bz - s.az) + side * 0.39;
          if (Math.abs((bridges.deckAt(x, z) ?? 0) - s.ha) > 0.1) throw Error('Okraj lávky ' + [x, z]);
        }
    }
    for (let i = -1000; i <= 1000; i++) {
      const z = 2256 + i / 10;
      if (Math.abs(contactHeight(-441, z) - contactHeight(-441, z + 0.1)) > 0.1 / 30) throw Error('Zlom troleje');
    }
    expect(contactHeight(-441, 2190)).toBe(5.7);
    expect(contactHeight(-441, 2322)).toBe(5.7);
    expect(vytonWires(body.spans).every((g) => g.attributes.position.array.every(Number.isFinite))).toBe(true);
  });
  it('měří podhled nad ulicemi po pěti centimetrech', () => {
    const ray = new Raycaster(new Vector3(), new Vector3(0, 1, 0));
    for (const [x, z] of [
      [-812, 2351],
      [-755, 2335],
      [-469, 2262],
      [-455.4, 2258],
      [-444, 2256],
      [-441, 2256],
      [-385, 2240],
      [-294, 2218],
    ]) {
      let min = Infinity;
      for (let i = -100; i <= 100; i++) {
        const pz = z + 0.05 * i;
        ray.ray.origin.set(x, ground(x, pz), pz);
        const hit = ray.intersectObjects(meshes, false)[0];
        if (hit) {
          min = Math.min(min, hit.distance);
          if (Math.abs((collision.soffitAt(x, pz, ground(x, pz)) ?? 0) - hit.point.y) > 0.01)
            throw Error('Kolize podhledu ' + [x, pz]);
        }
      }
      console.log('průjezd', x, min);
      if (x === -455.4) expect(Math.abs(min - 3.74)).toBeLessThan(0.2);
      expect(min).toBeLessThan(Infinity);
      expect(min).toBeGreaterThan(x === -444 || x === -441 ? contactHeight(x, z) + 0.3 : 3.6);
    }
  });
});

it('vede přívoz P5 oběma směry nejméně osm metrů od líce podpěr', () => {
  const tr = mergeTransitData(
    JSON.parse(read('transit.json').toString()),
    JSON.parse(read('transit-osm.json').toString()),
    JSON.parse(read('transit-ferries.json').toString()),
  );
  const ferries = tr.routes
    .filter((r) => r.mode === 'ferry')
    .flatMap((r) =>
      r.variants.map((v) => ({
        name: r.short,
        track: new Polyline(ferryShape(r, v)),
        stops: v.stops,
      })),
    );
  const p5 = ferries.filter((f) => f.name === 'P5');
  expect(p5).toHaveLength(2);
  const piers = bridges.supportAudit.filter((s) => s.bridge === 'Železniční most pod Vyšehradem');
  expect(piers).toHaveLength(2);
  const cruises = [sightseeingRoute, ...Object.values(cruisePaths())];
  for (const pier of piers) {
    const radius = Math.hypot(1.5, pier.halfWidth);
    const cruise = Math.min(...cruises.map((t) => t.project(pier.x, pier.z).d)) - radius;
    const nearest = Math.min(...ferries.map((f) => f.track.project(pier.x, pier.z).d));
    console.log('Pilíř', pier.x, 'výletní nejméně', cruise, 'přívoz od středu', nearest);
    expect(cruise).toBeGreaterThanOrEqual(8);
    expect(nearest).toBeGreaterThanOrEqual(8);
    const walls = bridges.navigationWalls
      .filter((w) => Math.hypot(w.ax - pier.x, w.az - pier.z) < 6)
      .map((w) => new Polyline([w.ax, w.az, w.bx, w.bz]));
    expect(walls).toHaveLength(4);
    for (const { track } of p5) {
      let min = Infinity;
      for (let s = 0; s < track.length; s += 0.05) {
        const [x, z] = track.sample(s);
        for (const wall of walls) min = Math.min(min, wall.project(x, z).d);
      }
      console.log('Od líce', pier.x, min);
      expect(min).toBeGreaterThan(8.05);
    }
  }
  const otherRoutes = [...cruises, ...ferries.filter((f) => f.name !== 'P5').map((f) => f.track)];
  for (const { track, stops } of p5) {
    expect(collision.boatRouteClear(track, 4.5, FERRY_CLEARANCE)).toBe(true);
    for (const stop of stops) expect(track.project(stop.x, stop.z).d).toBeLessThan(0.2);
    let last,
      turn = 0,
      distance = Infinity;
    for (let s = 4; s < track.length - 4; s += 0.1) {
      const [x, z] = track.sample(s);
      if (z < 2264 || z > 2290) continue;
      for (const route of otherRoutes) distance = Math.min(distance, route.project(x, z).d);
      for (const dx of [-5, 0, 5])
        for (const dz of [-5, 0, 5]) if (!terrain.water.pool(x + dx, z + dz)) throw Error('Mimo vodu ' + [x, z]);
      const [a, b] = track.sample(s - 4),
        [c, d] = track.sample(s + 4),
        heading = Math.atan2(c - a, d - b);
      if (last !== undefined) turn = Math.max(turn, Math.abs(angleDiff(last, heading)));
      last = heading;
    }
    console.log('Změna směru na 10 cm ve stupních', (turn * 180) / Math.PI);
    expect(turn).toBeLessThan(0.03);
    expect(distance).toBeGreaterThan(8);
  }
  const race = new BoatRace({
    ctx: { terrain },
    deps: { vehicles: { onImpact: [] } },
  } as unknown as ConstructorParameters<typeof BoatRace>[0]);
  expect(race.buildCourse()).toBe(true);
  const line = race['line']!;
  for (const pier of piers) expect(line.project(pier.x, pier.z).d).toBeGreaterThan(8);
  expect(collision.boatRouteClear(line, 2, 2)).toBe(true);
});
it('mezi hlavní deskou a lávkami se nedá propadnout', () => {
  for (const id of [31729914, 31729915]) {
    const s = vytonWalk(id, ground)[1];
    for (let i = 0; i < 2160; i++) {
      const t = i / 2160,
        x = s.ax + t * (s.bx - s.ax),
        z = s.az + t * (s.bz - s.az);
      const inner = vytonSection(x).z;
      for (let j = 0; j <= 60; j++) {
        const pz = z + ((inner - z) * j) / 60;
        if ((bridges.deckAt(x, pz) ?? 0) < 11.9) throw Error('Mezera ' + [x, pz]);
      }
    }
  }
});

it('vykreslí štěrk i obě kolejnice lícem nahoru v obou směrech', () => {
  for (const dir of [-1, 1]) {
    const railBuckets = new Map<string, { pos: number[] }>();
    const transit = Object.assign(Object.create(Transit.prototype), {
      ctx: { collision },
      railBuckets,
      railSeen: [new Map(), new Map(), new Map()],
    });
    const path = [-655, -460].map((x) => [x, vytonSection(x).z + dir * 2]);
    if (dir < 0) path.reverse();
    const track = new Polyline(path.flat());
    transit.railGeometry(track, 0.75, 6, undefined, true);
    let count = 0;
    for (const { pos } of railBuckets.values()) {
      for (let i = 0; i < pos.length; i += 9) {
        const a = new Vector3().fromArray(pos, i);
        const b = new Vector3().fromArray(pos, i + 3);
        const c = new Vector3().fromArray(pos, i + 6);
        expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
        expect(a.y).toBeCloseTo(a.y > 12.25 ? 12.3 : 12.21, 2);
        count++;
      }
    }
    expect(count).toBe(6 * Math.floor(track.length / 6));
  }
});

it('udrží říční část i se schody ve společné dávce a v rozpočtu obou detailů', () => {
  const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
  const { cells } = bridges as unknown as { cells: { levels: number[] }[] };
  const points = mesh.geometry.attributes.position,
    indices = mesh.geometry.index!;
  const counts = [0, 1].map((level) => {
    let count = 0;
    for (const cell of cells) {
      if (cell.levels[level] < 0) continue;
      const { indexStart, indexCount } = mesh.getGeometryRangeAt(cell.levels[level])!;
      for (let i = indexStart; i < indexStart + indexCount; i += 3) {
        const a = indices.getX(i),
          b = indices.getX(i + 1),
          c = indices.getX(i + 2);
        const x = (points.getX(a) + points.getX(b) + points.getX(c)) / 3;
        if (x < -666 || x > -448) continue;
        const z = (points.getZ(a) + points.getZ(b) + points.getZ(c)) / 3;
        if (Math.abs(z - vytonSection(x).z) < 18) count++;
      }
    }
    return count;
  });
  console.log('Výtoň v dávce mostů, zblízka a z dálky', counts);
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[0]).toBeLessThanOrEqual(6000);
  expect(counts[1]).toBeGreaterThan(0);
  expect(counts[1]).toBeLessThanOrEqual(500);
});

it('žádná lampa pod tratí u Výtoně a na Smíchově neprotíná desku', () => {
  const lamps = new StreetLamps(collision);
  for (const tx of [-2, -1]) {
    const tile = decodeTile(read('world/' + tileFile(tx, 4)));
    lamps.addChunk(tx + ',4', tile.roads, tile.areas);
    lamps.pump(Infinity);
  }
  const shapes = [historicGeometry(), modernGeometry()];
  const near = lamps
    .nearby(-520, 2300, 420)
    .filter((l) => l.x >= -882 && l.x <= -148 && Math.abs(l.z - vytonSection(l.x).z) < 30);
  expect(near.length).toBeGreaterThan(10);
  const vertex = new Vector3(),
    up = new Vector3(0, 1, 0);
  for (const lamp of near) {
    const points = shapes[lamp.style].attributes.position;
    for (let i = 0; i < points.count; i++) {
      vertex.fromBufferAttribute(points, i).applyAxisAngle(up, lamp.yaw);
      const x = lamp.x + vertex.x,
        z = lamp.z + vertex.z;
      const under = bridges.railSoffitAt(x, z);
      if (under !== undefined && lamp.y < (bridges.deckAt(x, z) ?? 0) && lamp.y + vertex.y >= under)
        throw Error('Průnik lampy ' + [lamp.x, lamp.z, x, z]);
    }
  }
  console.log('Lampy podél trati', near.length);
});

it('na Smíchově končí deska v nakresleném terénu po celé šířce', () => {
  const mesh = new Mesh(stefanikTerrainJoin(heightData, heightData, undefined, true), mat);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (let i = -112; i <= 112; i++) {
    const z = 2389.9 + i * 0.05,
      deck = bridges.deckAt(-880, z);
    expect(deck).not.toBeNull();
    ray.ray.origin.set(-880, 30, z);
    const y = ray.intersectObject(mesh)[0]?.point.y;
    expect(y, 'Z ' + z).toBeCloseTo(deck!, 2);
    expect(ground(-880, z)).toBeCloseTo(deck!, 3);
  }
});

it('osvětluje devíti svítidly každou lávku jen mezi madly', () => {
  expect(bridges.vytonLamps).toHaveLength(18);
  for (const id of [31729914, 31729915]) {
    const s = vytonWalk(id, ground)[1],
      dx = s.bx - s.ax,
      dz = s.bz - s.az,
      len = Math.hypot(dx, dz);
    const offset = (x: number, z: number) => ((z - s.az) * dx - (x - s.ax) * dz) / len;
    const lamps = bridges.vytonLamps.filter((l) => Math.abs(offset(l.x, l.z)) < 0.01);
    expect(lamps).toHaveLength(9);
    for (const l of lamps) {
      expect(l.y).toBeCloseTo(s.ha);
      expect(l.h).toBeGreaterThan(3);
      l.fan.forEach((r, i) => {
        const a = (i * 2 * Math.PI) / l.fan.length;
        expect(Math.abs(offset(l.x + r * Math.sin(a), l.z + r * Math.cos(a)))).toBeLessThanOrEqual(0.871);
      });
    }
  }
});
