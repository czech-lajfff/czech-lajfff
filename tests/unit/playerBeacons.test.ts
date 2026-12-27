import { HazardAction, roadReaction } from '../../src/city/pedHazard';
import { expect, it } from 'vitest';
import { PerspectiveCamera, Quaternion, Vector3, type Vector4 } from 'three';
import { BeaconGlow, beaconHalo } from '../../src/vehicles/beaconGlow';
import { carShell, DETAIL } from '../../src/vehicles/ultra/carShell';
import { MAT } from '../../src/vehicles/ultra/parts';
import { beaconSides, beaconY, beaconSpill, clearTrafficBeacons, incidentBeaconUniforms, isServiceKind, trafficBeacons } from '../../src/vehicles/beacons';
import { Vehicle, VehicleManager } from '../../src/vehicles/Vehicles';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { brakingDecelerationMps2, driveAccelerationMps2, roadFriction, turningRadiusM } from '../../src/vehicles/roadPhysics';

it('přepínač přijímá jen čtyři služební druhy', () => {
  for (const k of ['police', 'responseVan', 'ambulance', 'fire']) expect(isServiceKind(k)).toBe(true);
  for (const k of [null, 'taxi', 'constructor', '']) expect(isServiceKind(k)).toBe(false);
});

it('dvojzáblesk se střídá vlevo a vpravo, strany nesvítí naráz', () => {
  for (const t of [0, 0.8, 80]) expect([0.05, 0.16, 0.25, 0.36, 0.45, 0.56, 0.65].map(d => beaconSides(t + d))).toEqual([1, 0, 1, 0, 2, 0, 2]);
});

it('záře svítí jen na rozsvícené straně, zadní majáky má sanitka a cisterna', () => {
  const glow = new BeaconGlow(), at = new Vector3(10, 0, 20), turn = new Quaternion();
  glow.set(BODY_SPECS.ambulance, at, turn, 1);
  expect(glow.lights.slice(0, 4).map(l => l.w)).toEqual([1, 0, 1, 0]);
  expect(glow.lights[0].x).toBeGreaterThan(10);
  expect(glow.lights[2].z).toBeCloseTo(20 - BODY_SPECS.ambulance.length / 2 - 0.06);
  glow.set(BODY_SPECS.police, at, turn, 2);
  expect(glow.lights.slice(0, 4).map(l => l.w)).toEqual([0, 1, 0, 0]);
  expect(glow.points.visible).toBe(true);
  glow.clear();
  expect(glow.points.visible).toBe(false);
});

it('zadní záře je vidět jen zezadu, zepředu by visela přes hranu skříně', () => {
  const glow = new BeaconGlow(), camera = new PerspectiveCamera();
  const seen = (z: number) => {
    camera.position.set(4, 2.5, z); camera.updateMatrixWorld();
    (glow.points.onBeforeRender as (r: unknown, s: unknown, c: unknown) => void)({ getCurrentViewport: (v: Vector4) => v.set(0, 0, 1280, 720) }, null, camera);
    return glow.lights.slice(0, 4).map(l => l.w);
  };
  glow.set(BODY_SPECS.ambulance, new Vector3(), new Quaternion(), 1);
  expect(seen(10)).toEqual([1, 0, 0, 0]);
  expect(seen(-10)).toEqual([1, 0, 1, 0]);
  glow.set(BODY_SPECS.ambulance, new Vector3(), new Quaternion(), 2);
  expect(seen(-10)).toEqual([0, 1, 0, 1]);
  expect(beaconY(BODY_SPECS.ambulance, true)).toBeLessThan(beaconY(BODY_SPECS.ambulance, false));
});

it('záře kolem majáku je ve dne slabá, v noci plná a se soumrakem roste', () => {
  expect(beaconHalo(0)).toBeCloseTo(0.12);
  expect(beaconHalo(1)).toBeCloseTo(0.85);
  expect(beaconHalo(0.5)).toBeGreaterThan(beaconHalo(0.2));
  const glow = new BeaconGlow();
  glow.setDark(0);
  expect(glow.points.material.uniforms.uHalo.value).toBeCloseTo(0.12);
});

it('rozptyl majáku na povrchu klesá plynule se vzdáleností a je ohraničený', () => {
  expect(beaconSpill(0)).toBe(1);
  expect(beaconSpill(3)).toBeCloseTo(0.44, 2);
  expect(beaconSpill(6)).toBeCloseTo(0.1125);
  expect(beaconSpill(9)).toBeLessThan(0.02);
  expect(beaconSpill(14)).toBe(0);
  expect(beaconSpill(-1)).toBe(0);
  expect(beaconSpill(Number.NaN)).toBe(0);
});

it('sdílená uniforma má hráčský a tři provozní zdroje bez alokace při vymazání', () => {
  expect(incidentBeaconUniforms.uIncidentBeacons.value).toHaveLength(4);
  trafficBeacons[0].set(1, 2, 3, 1);
  clearTrafficBeacons();
  expect(trafficBeacons.every(b => b.x === 0 && b.y === 0 && b.z === 0 && b.w === 0)).toBe(true);
});

it('derives slower acceleration, braking, and larger turning radius from heavy service-vehicle specs', () => {
  const specs = (['police', 'responseVan', 'ambulance', 'fire'] as const).map(k => BODY_SPECS[k]);
  const acceleration = specs.map(s => driveAccelerationMps2(s, 0, 0, 30, roadFriction('asphalt')));
  expect(acceleration[0]).toBeGreaterThan(acceleration[1]);
  expect(acceleration[1]).toBeGreaterThan(acceleration[2]);
  expect(acceleration[2]).toBeGreaterThan(acceleration[3]);
  const policeBrake = brakingDecelerationMps2(specs[0], specs[0].payloadCapacityKg, roadFriction('asphalt'));
  const fireBrake = brakingDecelerationMps2(specs[3], specs[3].payloadCapacityKg, roadFriction('asphalt'));
  expect(fireBrake).toBeLessThan(policeBrake);
  const policeRadius = turningRadiusM(specs[0], 0, 2, specs[0].maxSteerAngleRad, 0.8, specs[0].wheelbase, specs[0].track);
  const fireRadius = turningRadiusM(specs[3], 0, 2, specs[3].maxSteerAngleRad, 0.8, specs[3].wheelbase, specs[3].track);
  expect(fireRadius).toBeGreaterThan(policeRadius);
});

it('chodec dá sanitce přednost podle přepínače majáku nezávisle na siréně', () => {
  const ambulance = new Vehicle('ambulance', 0, 0, 0, '#fff');
  const vehicles = Object.assign(Object.create(VehicleManager.prototype), {
    ctx: { outdoors: true, player: { mode: 'vehicle' } }, current: ambulance,
  }) as VehicleManager;
  ambulance.speed = 10;
  const react = () => roadReaction({ x: 0, z: 29 }, 0, 0, vehicles.roadHazard!);
  ambulance.siren = true;
  expect(react()).toBe(HazardAction.None);
  ambulance.siren = false;
  ambulance.beacons = true;
  expect(react()).toBe(HazardAction.Yield);
  ambulance.beacons = false;
  expect(react()).toBe(HazardAction.None);
});

it('záře v Ultra sedí na rampě podrobného modelu', () => {
  for (const body of ['ambulance', 'police', 'fire', 'responseVan'] as const) {
    const spec = BODY_SPECS[body], g = carShell(spec, DETAIL.far).body, p = g.attributes.position, mat = g.attributes.aInfo;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.count; i++) if (mat.getX(i) === MAT.BEACON && Math.abs(p.getZ(i) - spec.beacon!.z) < 0.2) {
      lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i));
    }
    expect(Math.abs(beaconY(spec, true) - (lo + hi) / 2), body).toBeLessThan(0.06);
  }
});
