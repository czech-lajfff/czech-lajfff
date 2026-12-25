import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { FAMILY_CAR, GRIP, TALL_VAN } from '../../src/physics/car/carModel';
import { GROUND_GROUPS } from '../../src/physics/PhysicsWorld';
import { carRig, ground, type Rig } from '../lib/car-rig';

const KMH = 1 / 3.6, DEG = 180 / Math.PI;
beforeAll(() => RAPIER.init());
type Height = (x: number, z: number) => number;
/** výškové pole po 3 m jako v CityColliders: na schodu udělá rampu, která ční do nižší vozovky */
function field(r: Rig, h: Height, groups = GROUND_GROUPS): void {
  const n = 65, size = (n - 1) * 3, y = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) y[j + i * n] = h(i * 3 - size / 2, j * 3 - size / 2);
  r.world.createCollider(RAPIER.ColliderDesc.heightfield(n - 1, n - 1, y, { x: size, y: 1, z: size }).setCollisionGroups(groups));
}
/** náplavka: vozovka v nule, od x = 1,2 m vedle auta o 4 m vyšší ulice; uzly pole leží na x = 0, 3, … */
const quay: Height = (x) => x > 1.2 ? 4 : 0;
function along(groups?: number): Rig {
  const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry, quay), 50 * KMH);
  if (groups !== undefined) field(r, quay, groups);
  r.run(4, () => { r.input.pedal = Math.max(-1, Math.min(1, 50 * KMH - r.car.forward)); });
  return r;
}

describe('dotyk karoserie se zemí', () => {
  it('podél nábřeží jede stejně, jako by hrubé výškové pole nebylo; bez skupin by do něj narazila', () => {
    const free = along(), city = along(GROUND_GROUPS), hit = along(0xffffffff);
    expect(city.body.translation()).toEqual(free.body.translation());
    expect(city.tilt() * DEG).toBeLessThan(1); expect(city.body.translation().z).toBeGreaterThan(50);
    expect(Math.abs(hit.body.translation().x) + hit.tilt()).toBeGreaterThan(0.3);
  });
  it('stěnu, předmět i ostatní tělesa na výškovém poli vnímá dál', () => {
    const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry), 50 * KMH); field(r, () => 0);
    const box = r.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1, 12));
    r.world.createCollider(RAPIER.ColliderDesc.cuboid(0.4, 0.4, 0.4).setMass(12), box);
    r.world.createCollider(RAPIER.ColliderDesc.cuboid(10, 3, 0.3).setTranslation(0, 3, 40));
    r.run(0.6); expect(box.translation().y).toBeGreaterThan(0.3);
    r.input.pedal = 0.3; r.run(5);
    expect(box.translation().z).toBeGreaterThan(14); expect(r.body.translation().z).toBeLessThan(39.8 - 2.2);
  });
  it('při běžné jízdě se spodek země nedotkne', () => {
    const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry, (_x, z) => 0.06 * Math.sin(z / 2)), 60 * KMH); let n = 0;
    r.run(5, () => { r.input.pedal = 0.3; r.input.steer = Math.sin(r.t * 2); n += r.hull.touching; });
    expect(n).toBe(0);
  });
  it.each([FAMILY_CAR, TALL_VAN])('na střeše i na boku leží v klidu na zemi a nepropadne se (%#)', (m) => {
    for (const roll of [Math.PI, Math.PI / 2]) {
      const r = carRig(m, ground(GRIP.asphaltDry), 0, 2.5);
      r.body.setRotation({ x: 0, y: 0, z: Math.sin(roll / 2), w: Math.cos(roll / 2) }, true);
      r.run(6); const a = { ...r.body.translation() }; r.run(2); const b = r.body.translation(), v = r.body.linvel();
      expect(r.hull.touching + r.car.grounded).toBeGreaterThanOrEqual(3); expect(b.y).toBeGreaterThan(0.3);
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeLessThan(0.1); expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(0.2);
    }
  });
  it('pád z 5 m skončí na kolech bez propadnutí a odskoku', () => {
    const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry), 20 * KMH, 5); let min = 9, late = 0;
    r.run(6, () => { const y = r.body.translation().y; min = Math.min(min, y); if (r.t > 1.5) late = Math.max(late, y); });
    expect(min).toBeGreaterThan(0.25); expect(late).toBeLessThan(1.2); expect(r.tilt() * DEG).toBeLessThan(2); expect(r.car.grounded).toBe(4);
  });
  it('sjezd z nábřeží: spadne o 2 m, neuvázne a jede dál', () => {
    const edge: Height = (_x, z) => z < 10 ? 2 : 0, r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry, edge), 40 * KMH, 2 + FAMILY_CAR.cg); field(r, edge);
    r.input.pedal = 0.5; r.run(6);
    expect(r.body.translation().z).toBeGreaterThan(30); expect(r.tilt() * DEG).toBeLessThan(3);
  });
  it('schod 1 m auto zastaví, nevymrští ho a vycouvat jde', () => {
    const step: Height = (_x, z) => z > 15 ? 1 : 0, r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry, step), 40 * KMH); let top = 0, hit = 0;
    r.input.pedal = 0.3; r.run(3, () => { top = Math.max(top, r.body.translation().y); hit = Math.max(hit, r.hull.impact); });
    expect(r.body.translation().z).toBeLessThan(13.2); expect(top).toBeLessThan(1.2); expect(hit).toBeGreaterThan(8);
    const z = r.body.translation().z; r.input.pedal = -1; r.run(4); expect(r.body.translation().z).toBeLessThan(z - 5);
  });
  it('obrubník 12 cm přejede v 50 km/h bez převrácení', () => {
    const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry, (x) => x > 2 ? 0.12 : 0), 50 * KMH); let tilt = 0;
    r.input.steer = 0.15; r.run(3, () => { tilt = Math.max(tilt, r.tilt()); });
    expect(r.body.translation().x).toBeGreaterThan(3); expect(tilt * DEG).toBeLessThan(10);
  });
});
