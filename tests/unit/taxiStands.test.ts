import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { TAXI_STANDS } from '../../src/data/taxiStands';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';
import { EDGE, NODE, WAY } from '../../src/data/roadCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { taxiQueueHeadway, taxiQueueWaitSeconds } from '../../src/activities/taxiMeter';
import { deriveTaxiStandLayout } from '../../src/activities/taxiStandLayout';
import { readRoads } from '../../tools/lib/road-files.mjs';

it('obsahuje pět jedinečných uzlů OSM amenity=taxi z herního výřezu', () => {
  expect(TAXI_STANDS).toHaveLength(5);
  expect(new Set(TAXI_STANDS.map(stand => stand.osmNode)).size).toBe(TAXI_STANDS.length);
  expect(TAXI_STANDS.map(stand => stand.osmNode)).toEqual([
    6516178569, 4476444064, 1478812388, 4715104951, 1461796967,
  ]);
  for (const stand of TAXI_STANDS) {
    expect(stand.lat).toBeGreaterThan(50.035);
    expect(stand.lat).toBeLessThan(50.135);
    expect(stand.lon).toBeGreaterThan(14.34);
    expect(stand.lon).toBeLessThan(14.505);
    expect(stand.queueAhead).toBeGreaterThan(0);
    expect(stand.ridesPerHour).toBeGreaterThan(0);
  }
});

const root = new URL('../../public/data/', import.meta.url);
const roads = readRoads();
const graph = new RoadGraph(roads);
const transit = JSON.parse(readFileSync(new URL('transit.json', root), 'utf8')) as {
  routes: { mode: string; variants: { stops: { x: number; z: number }[] }[] }[];
};
const stops = transit.routes.flatMap((r) => r.variants.flatMap((v) => v.stops));
const tiles = new Map<string, ReturnType<typeof decodeTile>>();
const buildingBounds = new Map<string, { b: ReturnType<typeof decodeTile>['buildings'][number]; minX: number; minZ: number; maxX: number; maxZ: number }[]>();

function tileAt(x: number, z: number) {
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500), key = `${tx},${tz}`;
  if (!tiles.has(key)) {
    const file = join(new URL('../../public/data/world/', import.meta.url).pathname, `t_${tx}_${tz}.bin`);
    tiles.set(key, decodeTile(readFileSync(file)));
    buildingBounds.set(key, tiles.get(key)!.buildings.map((b) => {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < b.p.length; i += 2) { minX = Math.min(minX, b.p[i]); maxX = Math.max(maxX, b.p[i]); minZ = Math.min(minZ, b.p[i + 1]); maxZ = Math.max(maxZ, b.p[i + 1]); }
      return { b, minX, minZ, maxX, maxZ };
    }));
  }
  return tiles.get(key)!;
}

function inRing(x: number, z: number, p: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 1e-8 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

function buildingAt(x: number, z: number): boolean {
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
  for (let ix = tx - 1; ix <= tx + 1; ix++) for (let iz = tz - 1; iz <= tz + 1; iz++) {
    try {
      const key = `${ix},${iz}`;
      if (!tiles.has(key)) tileAt(ix * 500, iz * 500);
      for (const box of buildingBounds.get(key) ?? []) {
        const { b } = box;
        if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue;
        if (!inRing(x, z, b.p) || b.holes?.some((h) => inRing(x, z, h))) continue;
        return true;
      }
    } catch { /* mimo hranice dat města */ }
  }
  return false;
}

it('odvozuje legální místa na všech pěti stanovištích z grafu silnic', () => {
  const layouts = TAXI_STANDS.map((stand) => {
    const layout = deriveTaxiStandLayout(stand, graph, stops, (x, z, heading) => {
      // Celé půdorysy vozů (čelo/záď i oba boky), ne jen jeden bod uprostřed.
      const fx = Math.sin(heading), fz = Math.cos(heading), rx = Math.cos(heading), rz = -Math.sin(heading);
      for (const along of [-2.2, 0, 2.2]) for (const across of [-0.8, 0.8])
        if (buildingAt(x + fx * along + rx * across, z + fz * along + rz * across)) return true;
      return false;
    });
    expect(layout, stand.id).not.toBeNull();
    expect(layout!.slots.length, stand.id).toBeGreaterThan(0);
    return { stand, layout: layout! };
  });
  for (const { stand, layout } of layouts) {
    const width = roads.ways.w[roads.edges.way[layout.edge]];
    for (const slot of layout.slots) {
      expect(buildingAt(slot.x, slot.z), `${stand.id}: budova`).toBe(false);
      const aheadX = Math.sin(slot.heading), aheadZ = Math.cos(slot.heading);
      const rightX = Math.cos(slot.heading), rightZ = -Math.sin(slot.heading);
      for (const along of [-2.2, 0, 2.2]) for (const across of [-0.8, 0.8]) {
        expect(buildingAt(slot.x + aheadX * along + rightX * across, slot.z + aheadZ * along + rightZ * across), `${stand.id}: obrys auta`).toBe(false);
      }
      for (let n = 0; n < roads.nodes.x.length; n++) {
        const crossing = !!(roads.nodes.flags[n] & NODE.CROSSING);
        const junction = graph.carDegree[n] >= 3;
        if (!crossing && !junction) continue;
        const dx = roads.nodes.x[n] - slot.roadX, dz = roads.nodes.z[n] - slot.roadZ;
        const along = dx * aheadX + dz * aheadZ;
        const across = Math.abs(dx * rightX + dz * rightZ);
        if (crossing && across < width / 2 + 1) expect(along <= -9.35 || along >= 9.35, `${stand.id}: přechod`).toBe(true);
        if (junction) expect(Math.hypot(dx, dz), `${stand.id}: křižovatka`).toBeGreaterThanOrEqual(Math.max(8.5, graph.nodeWidth[n] / 2 + 2.35));
      }
      expect(stops.every((stop) => Math.hypot(stop.x - slot.x, stop.z - slot.z) >= 14), `${stand.id}: zastávka`).toBe(true);
      expect((roads.ways.flags[roads.edges.way[slot.edge]] & WAY.TRAM) === 0, `${stand.id}: koleje`).toBe(true);
      expect((roads.edges.flags[slot.edge] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0).toBe(true);
      for (const edge of graph.edgesNear(slot.x, slot.z, 3)) {
        if (!(roads.ways.flags[roads.edges.way[edge]] & WAY.TRAM)) continue;
        graph.forEachSeg(edge, (ax, az, bx, bz) => {
          expect(segmentDistance(slot.x, slot.z, ax, az, bx, bz), `${stand.id}: kolej`).toBeGreaterThanOrEqual(1.26);
        });
      }
    }
  }
});

it('čekání je skutečné jen v režimech s reálným časem, ostatní zkrátí jeden vůz nejvýš na 20 sekund', () => {
  for (const mode of ['real-life', 'god'] as const) {
    expect(taxiQueueHeadway(8, 'tourist', 13, mode), mode).toBeGreaterThan(60);
    expect(taxiQueueWaitSeconds(8, 'tourist', 13, 1, mode), mode).toBeGreaterThan(20);
  }
  for (const mode of ['sports', 'multiplayer', 'mmo', 'simulation', 'hero', 'tour', 'flood'] as const) {
    const arcade = taxiQueueHeadway(8, 'tourist', 13, mode);
    expect(arcade, mode).toBeGreaterThanOrEqual(6);
    expect(arcade, mode).toBeLessThanOrEqual(20);
    expect(taxiQueueWaitSeconds(8, 'tourist', 13, 1, mode), mode).toBeLessThanOrEqual(20);
  }
});

it('katalog stanovišť: id jsou jedinečná a ve slug tvaru', () => {
  const ids = TAXI_STANDS.map(s => s.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
});

it('katalog stanovišť: český i anglický název jsou vyplněné a různé', () => {
  for (const stand of TAXI_STANDS) {
    expect(stand.name.trim().length, stand.id).toBeGreaterThan(0);
    expect(stand.nameEn.trim().length, stand.id).toBeGreaterThan(0);
    expect(stand.nameEn, stand.id).not.toBe(stand.name);
  }
});

it('katalog stanovišť: profily poptávky pokrývají turistická, nádražní i místní stanoviště', () => {
  const profiles = TAXI_STANDS.map(s => s.demand);
  for (const p of profiles) expect(['tourist', 'rail', 'local']).toContain(p);
  expect(new Set(profiles)).toEqual(new Set(['tourist', 'rail', 'local']));
  expect(profiles.filter(p => p === 'tourist')).toHaveLength(3);
  expect(profiles.filter(p => p === 'rail')).toHaveLength(1);
  expect(profiles.filter(p => p === 'local')).toHaveLength(1);
});

it('katalog stanovišť: směr jízdy je v rozsahu radiánů a počty jízd i fronty jsou celá čísla', () => {
  for (const stand of TAXI_STANDS) {
    expect(Number.isFinite(stand.heading), stand.id).toBe(true);
    expect(stand.heading, stand.id).toBeGreaterThanOrEqual(-Math.PI);
    expect(stand.heading, stand.id).toBeLessThanOrEqual(Math.PI);
    expect(Number.isInteger(stand.ridesPerHour), stand.id).toBe(true);
    expect(stand.ridesPerHour, stand.id).toBeGreaterThan(0);
    expect(Number.isInteger(stand.queueAhead), stand.id).toBe(true);
    expect(stand.queueAhead, stand.id).toBeGreaterThanOrEqual(0);
    expect(stand.lat, stand.id).toBeGreaterThanOrEqual(BBOX.south);
    expect(stand.lat, stand.id).toBeLessThanOrEqual(BBOX.north);
    expect(stand.lon, stand.id).toBeGreaterThanOrEqual(BBOX.west);
    expect(stand.lon, stand.id).toBeLessThanOrEqual(BBOX.east);
  }
});
