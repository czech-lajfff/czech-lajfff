import { readFileSync } from 'node:fs';
import { Matrix4, Scene } from 'three';
import { expect, it, vi } from 'vitest';
import { WasteJob } from '../../src/activities/wasteJob';
import type { GameCtx } from '../../src/core/ctx';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { FireCall } from '../../src/missions/FireCall';
import { pickIncident } from '../../src/missions/incidentSites';
import { PoliceAccident } from '../../src/missions/PoliceAccident';
import { PoliceCheck } from '../../src/missions/PoliceCheck';
import { roadSurface } from '../../src/missions/roadSurface';
import { CrashScene } from '../../src/missions/technical/crashScene';
import { TowJob } from '../../src/missions/TowJob';
import { readTowSave, TOW_DEPOT } from '../../src/missions/towLogic';
import { RaceNight } from '../../src/racing/raceNight';
import { MEET_SITES } from '../../src/racing/raceMeet';
import { generateRoute } from '../../src/racing/raceRoutes';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { VehicleManager, Vehicle } from '../../src/vehicles/Vehicles';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const base = decodeBase(readFileSync('public/data/world/base.bin')), graph = new RoadGraph(readRoads());
const terrain = new Terrain(decodeTerrain(readFileSync('public/data/terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);
const maps = { setMissionPoint: vi.fn() };
function setup(x: number, z: number) {
  const collision = new Collision(terrain, bridges), scene = new Scene();
  const ctx = { collision, terrain, scene, cityPos: { x, z }, player: { pos: { x, z } }, canTravel: true,
    hud: { notify: vi.fn() }, time: { today: { m: 6 }, day: 2, hours: 12 } } as unknown as GameCtx;
  // Skutečné addVehicle, bez posunu do strany a kreslení.
  const fleet: VehicleManager = Object.assign(Object.create(VehicleManager.prototype), {
    ctx, vehicles: [], group: scene, onImpact: [], tileSpots: new Map(), place: vi.fn(),
    freeVehicleSpawn: (_v: Vehicle, x: number, z: number) => ({ x, z }),
  });
  return { ctx, fleet, collision };
}
function below(v: Vehicle) {
  const { x, y, z } = v.pos;
  expect(y).toBeCloseTo(terrain.heightAt(x, z), 2);
}

it('Křižíkova: oba vozy u nehody jsou ve stejné ulici', () => {
  const { ctx, fleet } = setup(1877.825, 462.614);
  const add = vi.fn();
  const a = new PoliceAccident(ctx, { addIncident: vi.fn(), releaseOwner: vi.fn() } as never, { watchScene: vi.fn() } as never,
    { add } as never, maps as never, fleet, () => graph, { send: vi.fn() } as never, () => null, vi.fn());
  a.seedNext(1);
  expect(a.dispatch()).toBe(true);
  expect(a.state!.site.street).toBe('Křižíkova');
  a['build'](a.state!);
  expect(fleet.vehicles).toHaveLength(2);
  fleet.vehicles.forEach(below);
  expect(add).toHaveBeenCalledTimes(2);
  for (const [, x, y, z] of add.mock.calls) expect(y).toBeCloseTo(terrain.heightAt(x, z), 2);
  a['showCones'](a.state!.layout.cones.length);
  const cones = a['cones']!, matrix = new Matrix4();
  expect(cones.count).toBeGreaterThan(0);
  for (let i = 0; i < cones.count; i++) {
    cones.getMatrixAt(i, matrix);
    const [x, y, z] = matrix.elements.slice(12);
    expect(y).toBeCloseTo(terrain.heightAt(x, z), 2);
  }
});

it('Křižíkova: vyproštění, nabouraný vůz a sanitka pod mostem', () => {
  const { ctx, fleet } = setup(1919.433, -85.144);
  const site = pickIncident(graph, ctx.cityPos, 3, { min: 150, max: 1500 })!;
  expect(site.street).toBe('Křižíkova');
  new CrashScene(ctx, { temp: 20, p: { rain: 0, snow: 0 }, snowCover: 0 } as never, site, fleet, 3);
  expect(fleet.vehicles).toHaveLength(2);
  fleet.vehicles.forEach(below);
});

it.each(['policie', 'hasiči'])('stání pod Nuselským mostem: %s', kind => {
  const { ctx, fleet } = setup(663, 2452);
  const data = decodeTile(readFileSync('public/data/world/t_1_4.bin'));
  fleet['updateTileParking']({ key: '1,4', data } as never);
  const spot = fleet.deliverySpot()!;
  expect(spot.x).toBeCloseTo(666.1, 1);
  if (kind === 'policie') Object.assign(Object.create(PoliceCheck.prototype), { ctx, fleet, maps, clear: vi.fn() }).startPatrol(spot);
  else Object.assign(Object.create(FireCall.prototype), { ctx, vehicles: fleet }).spawnTruck(spot);
  expect(Math.abs(fleet.vehicles[0].pos.y - terrain.heightAt(spot.x, spot.z))).toBeLessThan(0.1);
});

it('svoz pod Štefánikovým mostem', () => {
  const { ctx, fleet } = setup(403.6, -872.1);
  const job = new WasteJob(ctx, fleet, () => graph, maps, { refuseSecond: () => false }, () => [], vi.fn(), () => ({ temp: 15 }));
  expect(job.start(false)).toBe(true);
  const { x, y, z } = job.shift!.truck.pos;
  expect(graph.nearest(403.6, -872.1, 'car')?.edge).toBe(58184);
  expect(y).toBe(ctx.collision.streetAt(x, z).y);
  expect(y).toBeLessThan(ctx.collision.groundAt(x, z).y);
});

it.each([undefined, 10.51, 52.52])('obnova odtahu u Nuselského mostu, uložená výška %s', y => {
  const { ctx, fleet } = setup(666.1, 2452);
  const target = { x: TOW_DEPOT.x - 9.5, z: TOW_DEPOT.z + 3.6, heading: Math.PI / 2, approach: TOW_DEPOT };
  const save = readTowSave({ v: 1, job: { truck: { x: 666.1, z: 2452, heading: 0, y }, target, step: 0, clock: 1, damage: 0, roughEvents: 0 } });
  const tow = Object.assign(Object.create(TowJob.prototype), { ctx, vm: fleet, graph: () => graph });
  const truck = tow.spawn(save.job!.truck);
  Object.assign(tow, { truck, target, mission: { state: 'active', step: 0, clock: 1, damage: 0, roughEvents: 0 } });
  expect(readTowSave(tow.serialize()).job?.truck.y).toBe(truck.pos.y);
  if (y === undefined) below(truck);
  else {
    expect(save.job!.truck).toMatchObject({ y });
    expect(truck.pos.y).toBeCloseTo(y, 2);
  }
});

it('na mostní hraně zůstane cisterna nahoře', () => {
  const { ctx, fleet, collision } = setup(666.1, 2452);
  const road = graph.nearest(666.1, 2452, 'car', 30, e => !!(graph.d.edges.flags[e] & EDGE.BRIDGE))!;
  const at = graph.pointAt(road.edge, road.s);
  const y = roadSurface(collision, graph, road.edge, at).y;
  const truck = Object.assign(Object.create(FireCall.prototype), { ctx, vehicles: fleet }).spawnTruck({ ...at, y });
  expect(truck.pos.y).toBeGreaterThan(terrain.heightAt(at.x, at.z) + 35);
  expect(truck.pos.y).toBe(collision.groundAt(at.x, at.z).y);
});

it('běžné přidání auta bez výšky dál dovoluje parkování na střeše', () => {
  const { fleet, collision } = setup(20, 20);
  const y = terrain.heightAt(20, 20) + 15;
  collision['floors'].set(collision['cellAt'](20, 20), [{ key: 'roof', y, p: [10, 10, 30, 10, 30, 30, 10, 30] }]);
  const car = new Vehicle('car', 20, 20, 0, '#ffffff', true);
  fleet.addVehicle(car);
  expect(car.pos.y).toBe(y);
});

it.each([
  { site: 2, seed: 33, edge: 9794, bridge: false },
  { site: 0, seed: 123, edge: 156008, bridge: true },
])('start noční jízdy a soupeři na úrovni hrany $edge', ({ site, seed, edge, bridge }) => {
  const { x, z } = MEET_SITES[site];
  const route = generateRoute(graph, { kind: 'sprint', x, z, seed })!;
  expect(route.steps[0].edge).toBe(edge);
  const { ctx, fleet, collision } = setup(x, z);
  const night = new RaceNight({ ctx, vehicles: fleet, graph: () => graph, maps, book: { starts: 0 },
    surface: () => ({ wet: 0, snow: 0 }) } as never);
  const marker = vi.spyOn(night['marker'], 'showSlot').mockImplementation(() => {});
  night.debug.routes.set('sprint', route);
  night['agree']('sprint', 2);
  const [sx, sy, sz] = marker.mock.calls[0];
  Object.assign(ctx.player.pos, { x: sx, z: sz });
  night['approach'](0);
  expect(fleet.vehicles).toHaveLength(3);
  for (const p of [{ x: sx, y: sy, z: sz }, ...fleet.vehicles.map(v => v.pos)]) {
    const ground = bridge ? collision.groundAt(p.x, p.z) : collision.streetAt(p.x, p.z);
    expect(ground.bridge).toBe(bridge);
    expect.soft(p.y).toBeCloseTo(ground.y, 2);
  }
});
