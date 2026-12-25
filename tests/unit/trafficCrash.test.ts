// Střet hráčova auta na vlastní fyzice s autem v provozu (#1347): hybnost, zastavení, návrat do pruhu a nepojízdný vůz.
import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EDGE, ROAD_CLASSES, WAY, decodeRoads, encodeRoads } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { canReturn, capsuleGap, returnLength, returnOffset } from '../../src/roads/crashReturn';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { CrashedCar, MAX_CRASHED } from '../../src/physics/car/CrashedCar';
import { PlayerCar, type CarPose } from '../../src/physics/car/PlayerCar';
import { cityProbe } from '../../src/physics/car/cityProbe';
import { GRIP } from '../../src/physics/car/carModel';
import { BODY_SPECS, type CarBody, type CarSpec } from '../../src/vehicles/carSpecs';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

/** střed pravého pruhu od osy silnice (m) */
const LANE = 1.8;
let world: PhysicsWorld;
beforeEach(async () => { world = new PhysicsWorld(() => true); await world.load(); });

const ground = (_x: number, _z: number, _y: number, out: { y: number; water: boolean }) => { out.y = 0; out.water = false; return out; };
/** rovná silnice na východ, 2 × 1 pruh; hráč v dodaném voze */
function scene(start: CarPose, body: CarBody = 'estate', physical = true) {
  const g = new RoadGraph(decodeRoads(encodeRoads({
    names: ['Rovná'], nodes: [{ x: 0, z: 0, flags: 0 }, { x: 900, z: 0, flags: 0 }],
    ways: [{ id: 1, cls: ROAD_CLASSES.indexOf('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 }],
    edges: [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [] }],
  })));
  const tiles = new Map<string, unknown>();
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) tiles.set(`${x},${z}`, {});
  const spec = BODY_SPECS[body], probe = (level: () => number) => cityProbe(ground, () => GRIP.asphaltDry, level);
  const car = new PlayerCar(world, spec, 0, probe(() => 0), start);
  const pos = new THREE.Vector3(start.x, 0, start.z), hits: number[] = [];
  const veh = { pos, heading: start.heading, speed: start.speed, spec: { radius: 1, water: false }, carSpec: spec, kind: 'car', model: { root: { uuid: 'p' } } };
  const vehicles = {
    current: veh, vehicles: [], physicalCar: physical ? car : null,
    crashBody: (s: CarSpec, pose: CarPose) => physical ? new CrashedCar(world, s, probe, pose) : null,
    impact: (_v: unknown, speed: number) => hits.push(speed), damageTrafficCar: () => {},
  };
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 }, collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, player: { pos, mode: 'vehicle' },
    audio: { context: null, muted: true, volumes: { effects: 0 }, crash: () => {} }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, vehicles as unknown as VehicleManager, () => [], () => 'clear', () => 0, () => []);
  traffic.maxCars = 0; traffic.setGraph(g);
  let pose = start;
  const frame = () => {
    const { to } = car.begin(pose); pose = car.settle(to, to);
    pos.set(pose.x, pose.y, pose.z); veh.heading = pose.heading; veh.speed = pose.speed;
    traffic.update(1 / 60); world.step(1 / 60);
  };
  return { traffic, car, veh, vehicles, hits, frame, run: (s: number) => { for (let t = 0; t < s; t += 1 / 60) frame(); } };
}

describe('střet s autem v provozu', () => {
  it('náraz zezadu: hybnost se zachová, obě auta zastaví a zasažené se vrátí do pruhu', () => {
    const s = scene({ x: 90, y: 0, z: LANE, heading: Math.PI / 2, speed: 9 }), c = s.traffic.spawnAt(0, true, 102, 0, 0, 'hatchback')!;
    c.stunned = 60; // stojí
    let t = 0, vx = 0;
    while (!c.crash && t++ < 180) { vx = s.car.body.linvel().x; s.frame(); }
    const body = (c.crash!.body as unknown as { car: PlayerCar }).car, m1 = s.car.model.mass, m2 = body.model.mass;
    const before = m1 * vx;
    for (let i = 0; i < 6; i++) s.frame();
    const after = m1 * s.car.body.linvel().x + m2 * body.body.linvel().x;
    expect(s.hits[0]).toBeGreaterThan(7);
    expect(body.body.linvel().x).toBeGreaterThan(3);
    // za desetinu sekundy ubere jen valení a motor
    expect(after / before).toBeGreaterThan(0.93); expect(after / before).toBeLessThan(1.01);
    const x0 = c.x; s.car.input.pedal = -1; s.run(3); s.car.input.pedal = 0;
    expect(c.x).toBeGreaterThan(x0); expect(['wait', 'loose']).toContain(c.crash!.phase);
    s.run(25);
    expect(c.crash).toBeNull(); expect(c.v).toBeGreaterThan(5);
    expect(Math.abs(c.h - Math.PI / 2)).toBeLessThan(0.02); expect(c.x).toBeGreaterThan(x0 + 20);
  });
  it('náraz z boku auto odstrčí a stočí, návrat do pruhu nikde neposkočí', () => {
    const s = scene({ x: 100.5, y: 0, z: -9, heading: 0, speed: 8 }), c = s.traffic.spawnAt(0, true, 102, 0, 0, 'hatchback')!;
    c.stunned = 60;
    let far = 0, turn = 0, jump = 0, spin = 0, last = { x: c.x, z: c.z, h: c.h };
    s.car.input.pedal = 0;
    for (let i = 0; i < 60 * 45; i++) {
      if (c.crash) s.car.input.pedal = s.car.wheels.forward > 0.5 ? -1 : i > 300 && i < 480 ? -0.5 : 0;
      s.frame();
      far = Math.max(far, Math.abs(c.z - LANE)); turn = Math.max(turn, Math.abs(c.h - Math.PI / 2));
      jump = Math.max(jump, Math.hypot(c.x - last.x, c.z - last.z)); spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(c.h - last.h), Math.cos(c.h - last.h)))); last = { x: c.x, z: c.z, h: c.h };
    }
    expect(far).toBeGreaterThan(0.5); expect(turn).toBeGreaterThan(0.05);
    expect(jump).toBeLessThan(0.3); expect(spin).toBeLessThan(0.12);
    expect(c.crash).toBeNull(); expect(Math.abs(c.z - LANE)).toBeLessThan(0.05);
  });
  it('silný náraz auto znehybní, zůstane stát a zmizí až mimo dohled', () => {
    const s = scene({ x: 80, y: 0, z: LANE, heading: Math.PI / 2, speed: 20 }), c = s.traffic.spawnAt(0, true, 102, 0, 0, 'hatchback')!;
    c.stunned = 60; s.run(2); s.car.input.pedal = -1; s.run(6); s.car.input.pedal = 0;
    expect(c.crash?.phase).toBe('wreck'); expect(c.damage.hazards).toBe(true);
    const at = [c.x, c.z]; s.run(20); expect([c.x, c.z]).toEqual(at);
    (s.traffic as unknown as { ctx: GameCtx }).ctx.player.pos.x += 400;
    (s.traffic as unknown as { spawnDespawn(g: unknown, p: unknown): void }).spawnDespawn((s.traffic as unknown as { graph: unknown }).graph, { x: c.x + 200, z: 0 });
    expect(s.traffic.cars).toHaveLength(0);
  });
  it('rozhýbané auto narazí do dalšího, najednou jich fyzika počítá nejvýš čtyři', () => {
    const s = scene({ x: 90, y: 0, z: LANE, heading: Math.PI / 2, speed: 25 }, 'wasteTruck');
    const cars = [102, 107.5, 113, 118.5, 124, 129.5].map((x) => s.traffic.spawnAt(0, true, x, 0, 0, 'hatchback')!);
    for (const c of cars) c.stunned = 60;
    let most = 0;
    for (let i = 0; i < 240; i++) { s.frame(); most = Math.max(most, cars.filter((c) => c.crash?.body.alive).length); }
    expect(most).toBeGreaterThan(2); expect(most).toBeLessThanOrEqual(MAX_CRASHED);
  });
  it('bez vlastní fyziky zůstává dnešní chování', () => {
    const s = scene({ x: 98, y: 0, z: LANE, heading: Math.PI / 2, speed: 9 }, 'estate', false), c = s.traffic.spawnAt(0, true, 102, 0, 0, 'hatchback')!;
    c.stunned = 60; s.frame(); s.frame();
    expect(c.crash).toBeNull(); expect(s.traffic.stats.crashes).toBeGreaterThan(0);
  });
  it('vrak po nárazu bez vlastní fyziky (kolo) stojí dál i na trase', () => {
    const s = scene({ x: 80, y: 0, z: LANE, heading: Math.PI / 2, speed: 20 }), c = s.traffic.spawnAt(0, true, 102, 0, 0, 'hatchback')!;
    c.stunned = 60; s.run(2); s.car.input.pedal = -1; s.run(6);
    expect(c.crash?.phase).toBe('wreck');
    const at = [c.s, c.x, c.z], bumps = s.traffic.stats.crashes;
    s.vehicles.physicalCar = null; s.vehicles.crashBody = () => null;
    s.veh.pos.set(c.x - 2.2, 0, c.z); s.veh.speed = 7; s.traffic.update(1 / 60);
    expect(s.traffic.stats.crashes).toBe(bumps + 1);
    s.veh.pos.set(c.x - 30, 0, -20); s.veh.speed = 0; // nablízku, ať vrak nezmizí
    for (let i = 0; i < 60 * 15; i++) s.traffic.update(1 / 60);
    expect(s.traffic.cars).toContain(c); expect([c.s, c.x, c.z]).toEqual(at); expect(c.v).toBe(0);
  });
  it.each(['běžné auto', 'vůz mise', 'pronásledované auto'])('převrácení: %s', (who) => {
    const s = scene({ x: 70, y: 0, z: LANE, heading: Math.PI / 2, speed: 0 });
    const job = who === 'vůz mise' ? s.traffic.dispatch({ owner: 'm', body: 'ambulance', from: { x: 102, z: 1 }, to: { x: 400, z: 1 } }) : null;
    const c = job?.car ?? s.traffic.spawnAt(0, true, 102, 0, 0, 'hatchback')!;
    if (who === 'pronásledované auto') expect(s.traffic.beginPursuit(c)).toBe(true);
    expect((s.traffic as unknown as { crashCar(c: unknown, hit: number): boolean }).crashCar(c, 16)).toBe(true);
    const { body } = (c.crash!.body as unknown as { car: PlayerCar }).car, x0 = c.x;
    body.setTranslation({ ...body.translation(), y: 1.2 }, true); body.setRotation({ x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2, w: 0 }, true);
    s.run(1); expect(c.crash!.body.upright).toBe(false);
    s.run(24);
    if (who === 'běžné auto') { expect(c.crash?.phase).toBe('wreck'); return; }
    expect(c.crash).toBeNull(); expect(c.x).toBeGreaterThan(x0 + 20); expect(Math.abs(c.z - LANE)).toBeLessThan(0.3);
  });
});

describe('návrat do pruhu', () => {
  it('začíná v místě střetu, končí v pruhu a směr odpovídá pohybu', () => {
    const o = { along: 0.5, side: 2, turn: 0.4 }, L = returnLength(o);
    expect(returnOffset(o, 0, L)).toMatchObject(o); expect(returnOffset(o, L, L).side).toBeCloseTo(0, 9);
    const straight = { along: 0, side: 2, turn: 0 }, a = returnOffset(straight, L / 2 - 0.01, L), b = returnOffset(straight, L / 2 + 0.01, L);
    // posun vpravo při jízdě vpřed zmenšuje natočení (levotočivě kladné)
    expect(a.turn).toBeCloseTo(-Math.atan((b.side - a.side) / 0.02), 2); expect(Math.abs(a.turn)).toBeLessThan(0.26);
  });
  it('auto odhozené dopředu za konec hrany se vrací vpřed, nikdy necouvá', () => {
    const o = { along: 7, side: 1, turn: 0 }, L = returnLength(o);
    expect(canReturn(o, true, 5)).toBe(true); expect(canReturn({ ...o, along: 9 }, true, 5)).toBe(false);
    for (let d = 0, last = -Infinity; d <= L; d += 0.1) { const at = d + returnOffset(o, d, L).along; expect(at).toBeGreaterThan(last); last = at; }
  });
  it('převrácené, daleko odhozené a hodně stočené auto se nevrací', () => {
    const o = { along: 0, side: 1, turn: 0.2 };
    expect(canReturn(o, true, 8)).toBe(true);
    for (const [q, up, hit] of [[o, false, 8], [o, true, 15], [{ ...o, side: 9 }, true, 8], [{ ...o, turn: 2 }, true, 8]] as const) expect(canReturn(q, up, hit)).toBe(false);
  });
  it('vzdálenost kapslí a normála od prvního ke druhému', () => {
    const g = capsuleGap({ x: 0, z: 0, h: 0, half: 2 }, { x: 3, z: 1, h: Math.PI / 2, half: 1 });
    expect(g.d).toBeCloseTo(2); expect(g.nx).toBeCloseTo(1); expect(g.nz).toBeCloseTo(0);
  });
});
