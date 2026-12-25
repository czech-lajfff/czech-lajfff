import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Scene } from 'three';
import { Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import type { Interiors } from '../../src/interiors/Interiors';
import type { Buildings } from '../../src/world/Buildings';
import type { LoadedTile, WorldStream } from '../../src/world/WorldStream';
import { toLatLon, toLocal } from '../../src/geo/proj';
import { rytirskaDoor } from '../../src/activities/rytirskaDoors';
import { hash01, pointInRing } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';

const { buildings, pois, roads } = decodeTile(readFileSync('public/data/world/t_-1_0.bin'));

const sidewalk = roads.find(r => r.id === 334463005)!;

it.each([
  { id: 4202172995, house: 30279218, kind: 'shop', threshold: [-44.6, 387.75], segment: 4 },
  { id: 4209679910, house: 30279217, kind: 'cafe', threshold: [-30.25, 372.525], segment: 6 },
])('Rytířská: $id před veřejným portálem, ne uvnitř domu', ({ id, house, kind, threshold, segment }) => {
  const poi = pois.find(p => p.id === id)!;
  const b = buildings.find(b => b.id === house)!;
  expect(poi.k).toBe(kind);
  expect(buildings.filter(b => pointInRing(poi.x, poi.z, b.p)).map(b => b.id)).toEqual([house]);
  const { x, z } = rytirskaDoor(poi, buildings)!;
  expect(buildings.some(b => pointInRing(x, z, b.p))).toBe(false);
  expect(Math.hypot(x - threshold[0], z - threshold[1])).toBeCloseTo(.9, 4);
  // Kolmý průmět na skutečný úsek chodníku, ne prodloužení přímky.
  const [ax, az, bx, bz] = sidewalk.p.slice(segment, segment + 4);
  const dx = bx - ax, dz = bz - az;
  const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
  expect(t).toBeGreaterThan(0);
  expect(t).toBeLessThan(1);
  expect(Math.hypot(x - ax - t * dx, z - az - t * dz)).toBeLessThan(sidewalk.w / 2);
  expect(x).toBeGreaterThan(threshold[0]);
  expect(z).toBeGreaterThan(threshold[1]);

  expect(rytirskaDoor({ ...poi, k: 'hotel' }, buildings)).toBeUndefined();
  expect(rytirskaDoor({ ...poi, z: poi.z + .1 }, buildings)).toBeUndefined();
  expect(rytirskaDoor(poi, buildings.filter(b => b.id !== house))).toBeUndefined();
  expect(rytirskaDoor(poi, [...buildings, b])).toBeUndefined();
  const p = b.p.slice();
  p[2] += .1;
  expect(rytirskaDoor(poi, [{ ...b, p }])).toBeUndefined();
});

it('nepřesouvá hotel v čp. 529, občerstvení v čp. 1023 ani jiné POI', () => {
  expect(pois.some(p => p.id === 4209679909)).toBe(true);
  expect(pois.some(p => p.id === 13659159850)).toBe(true);
  expect(pois.filter(p => rytirskaDoor(p, buildings)).map(p => p.id).sort()).toEqual([4202172995, 4209679910]);
});

// Skutečný posluchač načtení dlaždice: nestačí testovat samotný výpočet osy.
function load(id: number, kind?: string, special = false) {
  const poi = pois.find(p => p.id === id)!;
  const world = { onTileLoaded: [], onTileUnloaded: [] } as unknown as WorldStream;
  const ctx = { scene: new Scene(), collision: { freeSpot: () => ({ x: -40, z: 390 }), onAdded: [] } } as unknown as GameCtx;
  const nearby = { infosNear: () => buildings.map(rec => ({ rec })) } as unknown as Buildings;
  const places = new Places(ctx, { custom: new Map() } as Interiors, nearby, world);
  if (special) {
    const [lat, lon] = toLatLon(-42, 390);
    places.venueDoors.set(id, { lat, lon, name: () => '', open: () => {} });
  }
  world.onTileLoaded[0]({
    key: '-1,0', rect: { minX: -500, minZ: 0, maxX: 0, maxZ: 500 },
    data: { buildings, pois: [{ ...poi, k: kind ?? poi.k }] },
  } as LoadedTile);
  const matches = places.doors.filter(d => d.seed === 1 + Math.floor(hash01(id) * 1e6));
  expect(matches).toHaveLength(1);
  return matches[0];
}

it.each([
  [4202172995, 16.2, 16.4],
  [4209679910, 15.4, 15.6],
])('Places zapojí %i bez změny rozměrů a nepřebije zvláštní vchod', (id, w, h) => {
  const poi = pois.find(p => p.id === id)!;
  const door = load(id);
  expect(door).toMatchObject({ ...rytirskaDoor(poi, buildings), type: poi.k, tile: '-1,0' });
  expect(door.footprint?.map(n => +n.toFixed(1))).toEqual([w, h]);
  const [x, z] = toLocal(...toLatLon(-42, 390));
  expect(load(id, poi.k, true)).toMatchObject({ x, z, venue: expect.anything() });
});

it('Places zachová recepci hotelu v čp. 529 a volbu volného místa pro apartmán', () => {
  expect(load(4209679909)).toMatchObject({
    x: expect.closeTo(-40.111, 3), z: expect.closeTo(368.712, 3), lodging: { id: 4209679909, kind: 'hotel' },
  });
  expect(load(4209679910, 'apartment')).toMatchObject({ x: -40, z: 390, lodging: { kind: 'apartment' } });
});
