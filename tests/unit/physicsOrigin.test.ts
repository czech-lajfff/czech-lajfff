// Posuvný počátek fyziky (#1347, #1404): 20 km od středu města jako na Staroměstském náměstí a přesun za jízdy beze skoku.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import * as RAPIER from '@dimforge/rapier3d-compat';
import { AvatarFall } from '../../src/physics/AvatarFall';
import { CityColliders } from '../../src/physics/CityColliders';
import { HOME_R, ORIGIN_STEP, PhysicsWorld, type RBody } from '../../src/physics/PhysicsWorld';
import { PlayerCar, type CarPose } from '../../src/physics/car/PlayerCar';
import { GRIP } from '../../src/physics/car/carModel';
import { cityProbe } from '../../src/physics/car/cityProbe';
import { Avatar } from '../../src/player/Avatar';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { Collision, type Seg } from '../../src/world/Collision';

/** východní okraj Prahy, 20 km od Staroměstského náměstí */
const EDGE = { x: 19860.37, z: 767.21 };
const seg = (ax: number, az: number, bx: number, bz: number): Seg => ({ ax, az, bx, bz, base: 0, top: 8, id: 1 });
const loaded = async () => { const core = new PhysicsWorld(() => true); await core.load(); return core; };

interface Scene { core: PhysicsWorld; city: CityColliders; at: { x: number; z: number }; body(x: number, y: number, z: number, shape: RAPIER.ColliderDesc, speed?: number): RBody; pos(b: RBody): { x: number; y: number; z: number } }
/** rovina se zdí 10 m vpravo od `at`; `follow` = počátek jede s hráčem jako ve hře */
async function scene(at: { x: number; z: number }, follow = true, chunks = true): Promise<Scene> {
  const core = await loaded();
  const col = new Collision({ bbox: { minX: at.x - 500, minZ: at.z - 500, maxX: at.x + 500, maxZ: at.z + 500 }, heightAt: () => 0, water: { pool: () => 0 } } as never,
    { walls: [], deckAt: () => null } as never);
  col.addSegs('dum', [seg(at.x + 10, at.z - 30, at.x + 10, at.z + 30)]);
  if (follow) core.follow(at.x, at.z);
  const city = new CityColliders(core, () => col); city.chunksEnabled = chunks;
  for (let i = 0; i < 250; i++) city.update(at.x, 0, at.z, 2);
  return {
    core, city, at,
    body(x, y, z, shape, speed = 0) {
      const p = core.toPhysics({ x: at.x + x, y, z: at.z + z }), b = core.world!.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setLinvel(speed, 0, 0));
      core.world!.createCollider(shape, b); return b;
    },
    pos(b) { const p = core.toWorld(b.translation()); return { x: p.x - at.x, y: p.y, z: p.z - at.z }; },
  };
}

/** osm vteřin jízdy: rozjezd, slalom, brzda; vrátí polohy vůči startu po snímcích */
async function ride(at: { x: number; z: number }, o: { follow?: boolean; move?: (core: PhysicsWorld, frame: number, p: CarPose) => void } = {}) {
  const core = await loaded(), probe = cityProbe((x, z, _h, out) => { out.y = Math.sin((x - at.x) / 15) * 0.2; out.water = false; void z; return out; }, () => GRIP.asphaltDry, () => 0.3);
  if (o.follow !== false) core.follow(at.x, at.z);
  let pose: CarPose = { x: at.x, y: 0, z: at.z, heading: 0.7, speed: 0 };
  const car = new PlayerCar(core, BODY_SPECS.estate, 0, probe, pose), out: CarPose[] = [];
  for (let i = 0; i < 480; i++) {
    const t = i / 60;
    car.input.pedal = t < 5 ? 1 : t < 6 ? 0.2 : -0.7; car.input.steer = t > 2 && t < 5 ? Math.sin(t * 3) * 0.6 : 0;
    const { to } = car.begin(pose); pose = car.settle(to, to);
    o.move?.(core, i, pose); core.step(1 / 60);
    out.push({ ...pose, x: pose.x - at.x, z: pose.z - at.z });
  }
  return out;
}
const worst = (a: CarPose[], b: CarPose[], k: keyof CarPose) => Math.max(...a.map((p, i) => Math.abs(p[k] - b[i][k])));

describe('posuvný počátek fyziky', () => {
  it('v dnešní mapě zůstává v nule, dál jede s hráčem po násobcích 64 m a po návratu se vrátí', async () => {
    const core = await loaded();
    for (const [x, z] of [[0, 0], [6140, -5490], [-6020, 5500], [HOME_R, -HOME_R]]) { core.follow(x, z); expect(core.origin).toEqual({ x: 0, z: 0 }); }
    core.follow(EDGE.x, EDGE.z);
    const { x, z } = core.origin;
    expect([x % ORIGIN_STEP, z % ORIGIN_STEP]).toEqual([0, 0]); expect(Math.hypot(x - EDGE.x, z - EDGE.z)).toBeLessThan(ORIGIN_STEP);
    core.follow(EDGE.x + 900, EDGE.z); expect(core.origin.x).toBe(x);
    core.follow(EDGE.x + 1100, EDGE.z); expect(core.origin.x).toBeGreaterThan(x + 1000);
    const w = { x: EDGE.x, y: 3, z: EDGE.z }, p = core.toWorld(core.toPhysics(w));
    expect(p.x).toBeCloseTo(w.x, 9); expect(p.z).toBeCloseTo(w.z, 9); expect(p.y).toBe(3);
    core.follow(100, 100); expect(core.origin).toEqual({ x: 0, z: 0 });
  });

  it('auto jede 20 km od středu stejně jako v něm: poloha, rychlost i zatáčení', async () => {
    const home = await ride({ x: 0, z: 0 }), edge = await ride(EDGE), fixed = await ride(EDGE, { follow: false });
    expect(Math.hypot(home.at(-1)!.x, home.at(-1)!.z)).toBeGreaterThan(50);
    expect(Math.max(worst(home, edge, 'x'), worst(home, edge, 'z'))).toBeLessThan(0.05);
    expect(worst(home, edge, 'y')).toBeLessThan(0.005);
    expect(worst(home, edge, 'speed')).toBeLessThan(0.02);
    expect(worst(home, edge, 'heading')).toBeLessThan(0.002);
    // bez posunu počátku by se dráha rozešla
    expect(Math.max(worst(home, fixed, 'x'), worst(home, fixed, 'z'))).toBeGreaterThan(5 * Math.max(worst(home, edge, 'x'), worst(home, edge, 'z')));
  });

  it('přesun počátku za jízdy nehne polohou, rychlostí ani natočením', async () => {
    const still = await ride({ x: 0, z: 0 });
    const moved = await ride({ x: 0, z: 0 }, { move: (core, i, p) => { if (i % 60 === 30) core.recenter(p.x + (i % 120 ? 640 : -960), p.z + 320); } });
    for (const k of ['x', 'z'] as const) expect(worst(still, moved, k)).toBeLessThan(0.05);
    expect(worst(still, moved, 'speed')).toBeLessThan(0.02); expect(worst(still, moved, 'heading')).toBeLessThan(0.002);
    for (let i = 1; i < moved.length; i++) {
      const d = Math.hypot(moved[i].x - moved[i - 1].x, moved[i].z - moved[i - 1].z);
      expect(Math.abs(d - Math.hypot(still[i].x - still[i - 1].x, still[i].z - still[i - 1].z))).toBeLessThan(0.002);
    }
  });

  it.each([true, false])('kolize města jedou s počátkem: zem i zeď drží dál (části %s)', async (chunks) => {
    const s = await scene({ x: 3, z: 5 }, true, chunks), { core, city } = s, n = city.count, builds = city.stats.builds;
    const ball = s.body(5, 1, 0, RAPIER.ColliderDesc.ball(0.11).setMass(0.45), 6);
    for (let i = 0; i < 20; i++) core.step(1 / 60);
    const before = s.pos(ball), v = ball.linvel();
    core.recenter(6400, -3200);
    expect(s.pos(ball).x).toBeCloseTo(before.x, 3); expect(s.pos(ball).z).toBeCloseTo(before.z, 3); expect(ball.linvel()).toEqual(v);
    for (let i = 0; i < 200; i++) core.step(1 / 60);
    expect(s.pos(ball).x).toBeLessThan(10); expect(s.pos(ball).y).toBeCloseTo(0.11, 1);
    city.update(s.at.x, 0, s.at.z, 2);
    expect([city.count, city.stats.builds]).toEqual([n, builds]);
    const o = core.toPhysics({ x: s.at.x + 5, y: 1, z: s.at.z + 4 });
    expect(core.world!.castRay(new RAPIER.Ray(o, { x: 1, y: 0, z: 0 }), 20, true)!.timeOfImpact).toBeCloseTo(4.8, 2);
  });

  it('dva přesuny bez kroku mezi nimi kolize města neztratí', async () => {
    const s = await scene({ x: 3, z: 5 }, true, false), { core } = s;
    core.recenter(6400, -3200); core.recenter(-1280, 640); core.step(1 / 60);
    const o = core.toPhysics({ x: s.at.x + 5, y: 1, z: s.at.z + 4 });
    expect(core.world!.castRay(new RAPIER.Ray(o, { x: 1, y: 0, z: 0 }), 20, true)!.timeOfImpact).toBeCloseTo(4.8, 2);
  });

  it('spící předmět dál spí na místě a stojící hráč při přesunu nic neodhodí', async () => {
    const s = await scene({ x: 3, z: 5 }), { core } = s, box = s.body(0, 0.3, 0, RAPIER.ColliderDesc.cuboid(0.3, 0.3, 0.3).setMass(20));
    const near = core.toPhysics({ x: s.at.x + 0.75, y: 0.9, z: s.at.z }), player = core.world!.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(near.x, near.y, near.z));
    core.world!.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.35), player);
    for (let i = 0; i < 300; i++) core.step(1 / 60);
    expect(box.isSleeping()).toBe(true);
    const before = s.pos(box);
    core.recenter(-5120, 1280);
    expect(box.isSleeping()).toBe(true);
    for (let i = 0; i < 60; i++) { player.setNextKinematicTranslation(core.toPhysics({ x: s.at.x + 0.75, y: 0.9, z: s.at.z })); core.step(1 / 60); }
    const p = s.pos(box);
    expect(Math.hypot(p.x - before.x, p.y - before.y, p.z - before.z)).toBeLessThan(0.002);
    expect(Math.abs(player.linvel().x) + Math.abs(player.linvel().z)).toBeLessThan(0.05);
  });

  it('padající postava zůstane při přesunu celá a na místě', async () => {
    const s = await scene({ x: 3, z: 5 }), { core } = s, avatar = new Avatar();
    avatar.root.position.set(3, 1.5, 5); avatar.root.updateWorldMatrix(true, true);
    const fall = new AvatarFall(RAPIER, core.world!, avatar, new THREE.Vector3(1, -2, 0), avatar.root.position, core.origin);
    for (let i = 0; i < 20; i++) core.step(1 / 60);
    const world = () => { fall.pose(); avatar.root.updateWorldMatrix(true, true); return avatar.bones.map((b) => b.getWorldPosition(new THREE.Vector3())); };
    const before = world(); core.recenter(2560, 2560); const after = world();
    for (const [i, p] of after.entries()) expect(p.distanceTo(before[i])).toBeLessThan(0.002);
    core.step(1 / 60); for (const [i, p] of world().entries()) expect(p.distanceTo(before[i])).toBeLessThan(0.15);
    fall.dispose(); avatar.dispose();
  });
});
