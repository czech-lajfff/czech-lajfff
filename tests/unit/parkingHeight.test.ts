import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { RoadMaintenance } from '../../src/activities/RoadMaintenance';
import { GameTime } from '../../src/core/GameTime';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { PARK_MAX_TILT, parkedGround, parkedLook, parkedSupport } from '../../src/vehicles/StreetParking';
import { Embankments, fitQuays } from '../../src/world/embankment';
import { fitSmichovQuayTerrain } from '../../src/world/smichovQuayProfile';
import type { TileListener } from '../../src/world/WorldStream';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { VehicleManager, type Vehicle } from '../../src/vehicles/Vehicles';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const base = decodeBase(readFileSync('public/data/world/base.bin')), graph = new RoadGraph(readRoads());
const terrain = new Terrain(decodeTerrain(readFileSync('public/data/terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);
const collision = new Collision(terrain, bridges);

function setup(x: number, z: number) {
  const pos = { x, z, y: collision.standAt(x, z) };
  const ctx = { collision, terrain, player: { pos }, cityPos: pos, canTravel: true, world: { isAreaLoaded: () => true } };
  const freeVehicleSpawn = vi.fn((_v: Vehicle, x: number, z: number, _y: number) => ({ x, z }));
  const vehicles: VehicleManager = Object.assign(Object.create(VehicleManager.prototype), {
    ctx, vehicles: [], group: new Scene(), tileSpots: new Map(), tileBikes: new Map(), place: vi.fn(),
    freeVehicleSpawn, parkingHeading: (_x: number, _z: number, h: number) => h, rnd: () => 0,
  });
  return { ctx, vehicles, freeVehicleSpawn };
}

it.each([
  { tx: 1, tz: 4, x: 666.1, z: 2452, mapped: true },
  { tx: 2, tz: -6, x: 1115.81, z: -2576.31, mapped: false },
])('sdílené auto pod mostem na stání z dlaždice $tx, $tz', ({ tx, tz, x, z, mapped }) => {
  const { vehicles } = setup(x + 100, z);
  const data = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
  vehicles['updateTileParking']({ key: 'test', tx, tz, data } as never);
  const spot = vehicles['parkSpots'].find(s => Math.hypot(s.x - x, s.z - z) < 0.1)!;
  expect(!!spot.slot).toBe(mapped);
  vehicles['parkSpots'] = [spot];
  expect(vehicles['streamParked'](1)).toBe(1);
  const p = vehicles.vehicles[0].pos;
  expect(Math.abs(p.y - collision.standAt(p.x, p.z))).toBeLessThan(0.1);
  expect(p.y).toBeLessThan(collision.groundAt(p.x, p.z).y);
});

it('údržba pod Štefánikovým mostem kontroluje překážky už při vložení na nábřeží', () => {
  const { ctx, vehicles, freeVehicleSpawn } = setup(403.6, -872.1);
  const job = Object.assign(Object.create(RoadMaintenance.prototype), {
    ctx, vehicles, graph: () => graph, kind: () => 'sweep', busy: () => false,
  });
  const { kind, route, truck } = job.plan();
  expect(truck.y).toBeLessThan(collision.groundAt(truck.x, truck.z).y);
  job.activate(kind, route, truck, route.steps.map(() => []), 0);
  expect(freeVehicleSpawn.mock.calls[0][3]).toBe(truck.y);
  expect(vehicles.vehicles[0].pos.y).toBe(truck.y);
});

describe('přistavené, sdílené i přemístěné auto stojí na stejné koruně nábřeží jako vykreslené auto', () => {
  const data = decodeTerrain(readFileSync('public/data/terrain.bin'));
  fitSmichovQuayTerrain(data);
  const quays = fitQuays(data, base.water, base.bridges);
  const land = new Terrain(data, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const ground = new Collision(land, new Bridges(base, land));
  const world = { base, onTileLoaded: [] as TileListener[], onTileUnloaded: [] };
  new Embankments(world as never, new Scene(), ground, { addFixed: vi.fn(), removeChunk: vi.fn() } as never, new GameTime(), quays);
  const tile = decodeTile(readFileSync('public/data/world/t_0_-2.bin'));
  for (const load of world.onTileLoaded) load({ key: '0,-2', data: tile } as never);
  it.each([342, 336])('stání u x = %i', x => {
    const { ctx, vehicles } = setup(x + 100, -641);
    ctx.collision = ground;
    ctx.terrain = land;
    vehicles['updateTileParking']({ key: '0,-2', tx: 0, tz: -2, data: tile } as never);
    const spot = vehicles['parkSpots'].find(p => Math.abs(p.x - x) < 0.3 && Math.abs(p.z + 641) < 1)!;
    vehicles['parkSpots'] = [spot];
    const wheels = (px: number, pz: number) => parkedGround(ground.standAt(px, pz), ground.quayCrownAt, px, pz);
    const drawn = parkedSupport(wheels, spot.x, spot.z, spot.h, BODY_SPECS[parkedLook(spot.x, spot.z).body]).y;
    expect(drawn - ground.standAt(spot.x, spot.z)).toBeGreaterThan(0.3);
    expect(Math.abs(vehicles.deliverySpot()!.y - drawn)).toBeLessThan(0.1);
    expect(vehicles['streamParked'](1)).toBe(1);
    const car = vehicles.vehicles[0];
    expect(Math.abs(car.pos.y - drawn)).toBeLessThan(0.1);

    // Po uzavření sousední ulice je stejné stání jediný volný cíl.
    car.pos.x += 50;
    vehicles.parkingClosed = px => px > spot.x + 10;
    const unseen = vi.fn(() => true);
    expect(vehicles.relocateParked(car, unseen)).toBe(true);
    expect.soft(car.pos.y).toBeCloseTo(drawn, 5);
    expect.soft(unseen).toHaveBeenLastCalledWith(spot.x, drawn, spot.z);
  });
});

it('na strmé ulici stojí všechna kola na zemi, nad mezí se náklon zastaví', () => {
  const spec = { axleZ: 1.3, track: 0.75 };
  const steep = parkedSupport((x) => x * 0.5, 0, 0, 0, spec);
  expect(Math.tan(steep.roll)).toBeCloseTo(0.5);
  expect(Math.tan(parkedSupport((x) => x * 0.9, 0, 0, 0, spec).roll)).toBeCloseTo(PARK_MAX_TILT);
});
