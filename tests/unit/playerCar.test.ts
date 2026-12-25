import { beforeEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { PlayerCar, limitPedal, roadGrip, type CarPose } from '../../src/physics/car/PlayerCar';
import { cityProbe } from '../../src/physics/car/cityProbe';
import { GRIP, type Grip } from '../../src/physics/car/carModel';
import { BODY_SPECS, type CarBody } from '../../src/vehicles/carSpecs';

let world: PhysicsWorld;
beforeEach(async () => { world = new PhysicsWorld(() => true); await world.load(); });
const start: CarPose = { x: 5, y: 0, z: -3, heading: 0.7, speed: 0 };
interface Drive { car: PlayerCar; pose: CarPose; frame(dt?: number, fix?: (to: CarPose) => { pose: CarPose; n?: { x: number; z: number } }): CarPose }
/** stejný sled jako ve hře: začátek snímku, vyřešení nárazu, pak kroky fyziky */
function drive(body: CarBody = 'estate', pose = start, height = (_x: number, _z: number) => 0, grip: Grip = GRIP.asphaltDry): Drive {
  let level = pose.y;
  const probe = cityProbe((x, z, _h, out) => { out.y = height(x, z); out.water = false; return out; }, () => grip, () => level);
  const d: Drive = {
    car: new PlayerCar(world, BODY_SPECS[body], 0, probe, pose), pose: { ...pose },
    frame(dt = 1 / 60, fix) {
      const { to } = d.car.begin(d.pose), r = fix?.(to);
      d.pose = d.car.settle(to, r?.pose ?? to, r?.n); level = d.pose.y;
      world.step(dt);
      return d.pose;
    },
  };
  return d;
}
const go = (d: Drive, seconds: number, dt = 1 / 60): void => { for (let t = 0; t < seconds; t += dt) d.frame(dt); };

describe('hráčovo auto ve světě Rapieru', () => {
  it.each(['estate', 'wasteTruck'] as const)('%s: stojí přesně tam, kde ho hra postavila', (body) => {
    const d = drive(body); go(d, 2);
    for (const k of ['x', 'y', 'z', 'heading', 'speed'] as const) expect(Math.abs(d.pose[k] - start[k])).toBeLessThan(0.02);
    expect(Math.abs(d.car.pitch) + Math.abs(d.car.roll)).toBeLessThan(0.01);
  });
  it('rozjede se po směru, při brzdění klopí dopředu a v levé zatáčce se nakloní doprava', () => {
    const d = drive(); d.car.input.pedal = 1; go(d, 4);
    const ahead = (d.pose.x - 5) * Math.sin(0.7) + (d.pose.z + 3) * Math.cos(0.7);
    expect(ahead).toBeGreaterThan(20); expect(d.pose.speed).toBeGreaterThan(12); expect(d.car.pitch).toBeLessThan(0);
    d.car.input.steer = 1; d.car.input.pedal = 0; go(d, 0.8);
    expect(d.pose.heading).toBeGreaterThan(0.8); expect(d.car.roll).toBeGreaterThan(0.005); // levý bok nahoru
    d.car.input.steer = 0; d.car.input.pedal = -1; go(d, 0.4); expect(d.car.pitch).toBeGreaterThan(0.01);
  });
  it('ruční brzda zablokuje jen zadní kola, na sněhu se bez asistentů hnaná kola protočí', () => {
    const d = drive('estate', { ...start, speed: 14 }), { wheels, model } = d.car; go(d, 0.3);
    expect(wheels.axleSpin(true) * model.wheelR).toBeCloseTo(d.pose.speed, 0); expect(wheels.axleSpin(false) * model.wheelR).toBeCloseTo(d.pose.speed, 0);
    d.car.input.handbrake = true; go(d, 0.4);
    expect(d.pose.speed).toBeGreaterThan(5); expect(wheels.axleSpin(false)).toBeCloseTo(0, 1); expect(wheels.axleSpin(true) * model.wheelR).toBeGreaterThan(d.pose.speed * 0.8);
    d.car.dispose();
    const snow = drive('estate', start, undefined, GRIP.snow); snow.car.wheels.assists = false; snow.car.input.pedal = 1; go(snow, 1);
    expect(snow.car.wheels.axleSpin(true) * model.wheelR).toBeGreaterThan(snow.pose.speed * 1.5);
    expect(snow.car.wheels.axleSpin(false) * model.wheelR).toBeCloseTo(snow.pose.speed, 0);
  });
  it('při 144 snímcích za sekundu je pohyb plynulý', () => {
    const d = drive('estate', { ...start, speed: 15 }); d.car.input.pedal = 0.3; go(d, 0.5, 1 / 144);
    let last = d.pose, lo = 9, hi = 0;
    for (let i = 0; i < 200; i++) { const p = d.frame(1 / 144), s = Math.hypot(p.x - last.x, p.z - last.z); lo = Math.min(lo, s); hi = Math.max(hi, s); last = p; }
    expect(lo).toBeGreaterThan(hi * 0.85);
  });
  it('převezme zásah hry: zastavení i přesun', () => {
    const d = drive('estate', { ...start, speed: 15 }); go(d, 0.5);
    d.pose = { ...d.pose, speed: 0 }; const at = { ...d.pose }; go(d, 0.5);
    expect(Math.abs(d.pose.speed)).toBeLessThan(0.2); expect(Math.hypot(d.pose.x - at.x, d.pose.z - at.z)).toBeLessThan(0.7);
    d.pose = { x: 200, y: 0, z: 100, heading: -1, speed: 0 }; go(d, 0.5);
    expect(d.pose.x).toBeCloseTo(200, 1); expect(d.pose.heading).toBeCloseTo(-1, 1);
  });
  it('náraz do zdi vezme jen rychlost do zdi, šikmo auto pokračuje podél', () => {
    const wall = (d: Drive) => (to: CarPose) => to.x > 8 ? { pose: { ...to, x: 8 }, n: { x: -1, z: 0 } } : { pose: to };
    const d = drive('estate', { x: 0, y: 0, z: 0, heading: Math.PI / 2, speed: 14 });
    for (let i = 0; i < 90; i++) d.frame(1 / 60, wall(d));
    expect(d.pose.x).toBeLessThan(8.3); expect(Math.abs(d.pose.speed)).toBeLessThan(1);
    const s = drive('estate', { x: 0, y: 0, z: 0, heading: 0.5, speed: 14 });
    for (let i = 0; i < 90; i++) s.frame(1 / 60, wall(s));
    expect(s.pose.x).toBeLessThan(8.3); expect(s.pose.z).toBeGreaterThan(12); expect(s.pose.speed).toBeGreaterThan(5);
  });
  it('kopec a sjezd: výška sleduje vozovku', () => {
    const h = (_x: number, z: number) => 0.1 * z, d = drive('estate', { x: 0, y: 0, z: 0, heading: 0, speed: 8 }, h);
    d.car.input.pedal = 0.4; go(d, 4);
    expect(d.pose.z).toBeGreaterThan(20); expect(Math.abs(d.pose.y - h(0, d.pose.z))).toBeLessThan(0.1); expect(d.car.pitch).toBeLessThan(-0.06);
  });
  it('převrácené auto se po chvíli postaví na kola', () => {
    const d = drive(); d.car.body.setTranslation({ x: 5, y: 1.4, z: -3 }, true); d.car.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true); d.car.settle(d.pose, d.pose);
    go(d, 6); const q = d.car.body.rotation(); expect(1 - 2 * (q.x ** 2 + q.z ** 2)).toBeGreaterThan(0.99); expect(d.car.wheels.grounded).toBe(4);
  });
  it('po uvolnění nezůstane těleso ani háček', () => {
    const d = drive(), n = world.world!.bodies.len(); d.car.dispose(); d.car.dispose();
    expect(world.world!.bodies.len()).toBe(n - 1); expect(world.beforeStep.size + world.afterStep.size).toBe(0); expect(d.car.alive).toBe(false);
  });
});

it('přilnavost klesá s mokrem i sněhem, mez rychlosti ubírá jen plyn', () => {
  for (const s of ['asphalt', 'sett', 'paving', 'concrete', 'unpaved'] as const) {
    expect(roadGrip(s, 1, 0).peak).toBeLessThan(roadGrip(s, 0, 0).peak); expect(roadGrip(s, 0, 1).peak).toBeLessThanOrEqual(roadGrip(s, 1, 0).peak);
    expect(roadGrip(s, 0.5, 0.5).slide).toBeLessThan(roadGrip(s, 0.5, 0.5).peak);
  }
  expect(limitPedal(1, 38, 38, 6)).toBe(0); expect(limitPedal(-1, 38, 38, 6)).toBe(-1); expect(limitPedal(-1, -6, 38, 6)).toBe(-0); expect(limitPedal(1, 10, 38, 6)).toBe(1);
});
