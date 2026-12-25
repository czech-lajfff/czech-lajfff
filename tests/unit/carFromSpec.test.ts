import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SPECS, type CarBody, type CarSpec } from '../../src/vehicles/carSpecs';
import { TURNING_CIRCLE, carFromSpec } from '../../src/physics/car/carFromSpec';
import { GRIP, type CarModel, type Grip } from '../../src/physics/car/carModel';
import { carRig, ground, type Rig } from '../lib/car-rig';

const KMH = 1 / 3.6, DEG = 180 / Math.PI, BODIES = Object.keys(BODY_SPECS) as CarBody[];
beforeAll(() => RAPIER.init());
function cruise(m: CarModel, grip: Grip, kmh: number): Rig {
  const r = carRig(m, ground(grip), kmh * KMH);
  r.run(0.5, () => { r.body.setLinvel({ x: 0, y: r.body.linvel().y, z: kmh * KMH }, true); });
  r.car.reset(kmh * KMH);
  return r;
}
const keep = (r: Rig, kmh: number): void => { r.input.pedal = Math.max(-1, Math.min(1, kmh * KMH - r.car.forward)); };
function sprint(m: CarModel, kmh: number): number {
  const r = carRig(m, ground(GRIP.asphaltDry)); r.run(1); r.input.pedal = 1;
  return r.run(60, () => r.car.forward > kmh * KMH);
}
function stop(m: CarModel, kmh: number, grip: Grip = GRIP.asphaltDry): number {
  const r = cruise(m, grip, kmh), z = r.body.translation().z;
  r.input.pedal = -1; r.run(30, () => r.car.forward < 0.2);
  return r.body.translation().z - z;
}
function circle(m: CarModel): number {
  const r = carRig(m, ground(GRIP.asphaltDry)); r.input.steer = 1;
  let lo = 1e9, hi = -1e9; r.run(4, () => keep(r, 6));
  r.run(40, () => { keep(r, 6); const w = r.car.wheels[1], h = r.heading(), x = r.body.translation().x + (w.x - 0.1) * Math.cos(h) + w.z * Math.sin(h); lo = Math.min(lo, x); hi = Math.max(hi, x); });
  return hi - lo;
}

/** Skutečné vozy: hmotnost, výkon a 0–100 km/h udává výrobce (katalog ADAC), brzdnou dráhu naměřil test. Zdroje v docs/PHYSICS.md. */
const REAL: readonly [string, CarBody, number, number, number, number?][] = [
  ['Opel Corsa 1.2 Turbo', 'hatchback', 1233, 96, 8.7, 35.4],
  ['Škoda Octavia Combi 1.5 TSI', 'estate', 1500, 110, 8.6, 35.1],
  ['VW Touran 1.5 TSI', 'mpv', 1515, 110, 8.9],
  ['Škoda Kodiaq RS 2.0 TSI', 'suv', 1868, 195, 6.3],
  ['VW Transporter T6.1 2.0 TDI', 'van', 2082, 110, 11.2],
];

describe('převod carSpecs → CarModel', () => {
  it.each(REAL)('%s: 0–100 km/h podle výrobce ± 10 %, brzdná dráha podle testu ± 2 m', (_n, body, massKg, powerKw, t100, brake) => {
    const m = carFromSpec({ ...BODY_SPECS[body], massKg, powerKw } as CarSpec), t = sprint(m, 100);
    if (process.env.PRINT) console.log(_n, t.toFixed(2), t100, stop(m, 100).toFixed(1), brake);
    expect(Math.abs(t / t100 - 1)).toBeLessThan(0.1);
    if (brake) expect(Math.abs(stop(m, 100) - brake)).toBeLessThan(2);
  });
  it('hasiči s plnou nádrží 0–65 km/h za 16–20 s (specifikace Narok)', () => {
    const t = sprint(carFromSpec(BODY_SPECS.fire, 4000), 65);
    if (process.env.PRINT) console.log('fire', t);
    expect(t).toBeGreaterThan(16); expect(t).toBeLessThan(20);
  });
  it.each(BODIES)('%s: rozumné hodnoty, brzdí nad zákonné minimum a zrychlí', (body) => {
    const s = BODY_SPECS[body], m = carFromSpec(s), heavy = s.massKg > 5000, d = stop(m, 80), t = sprint(m, 50);
    if (process.env.PRINT) console.log(body, 'brzda80', d.toFixed(1), '0-50', t.toFixed(1), '0-100', heavy ? '-' : sprint(m, 100).toFixed(1), 'kruh', circle(m).toFixed(1));
    for (const v of Object.values(m).flat()) expect(Number.isFinite(v)).toBe(true);
    // brzdová reference z tabulky je zákonné minimum při plné hmotnosti
    expect(d).toBeLessThan((80 * KMH) ** 2 / 2 / s.grossBrakeDecelerationMps2);
    expect(t).toBeLessThan(heavy ? 15 : 6);
    expect(m.track).toBeGreaterThan(1.4); expect(m.track).toBeLessThan(s.width);
  });
  it.each(Object.entries(TURNING_CIRCLE) as [CarBody, number][])('%s: průměr otáčení %f m ± 0,6 m', (body, d) => {
    expect(Math.abs(circle(carFromSpec(BODY_SPECS[body])) - d)).toBeLessThan(0.6);
  });
  it.each(BODIES)('%s: slalom prázdného i plně naloženého vozu nepřevrátí a po puštění volantu se srovná', (body) => {
    const s = BODY_SPECS[body], fast = s.massKg > 5000 ? 85 : 120; let worst = 0;
    for (const m of [carFromSpec(s), carFromSpec(s, s.payloadCapacityKg)]) for (const grip of [GRIP.asphaltDry, GRIP.snow]) for (const kmh of [50, fast]) for (const period of [1, 2.4]) {
      const r = cruise(m, grip, kmh); let tilt = 0;
      r.run(6, () => { r.input.steer = Math.sin(r.t * 2 * Math.PI / period) > 0 ? 1 : -1; r.input.pedal = 0.5; tilt = Math.max(tilt, r.tilt()); });
      worst = Math.max(worst, tilt * DEG);
      r.input.steer = 0; r.run(3);
      expect(Math.abs(r.body.angvel().y)).toBeLessThan(0.05);
    }
    if (process.env.PRINT) console.log(body, 'náklon', worst.toFixed(1));
    expect(worst).toBeLessThan(10);
  });
  it('náklad přidá hmotnost, zvedne těžiště a zpomalí rozjezd; dvě zadní nápravy se spojí', () => {
    const s = BODY_SPECS.wasteTruck, a = carFromSpec(s), b = carFromSpec(s, 1e9);
    expect(b.mass).toBe(26000); expect(b.cg).toBeGreaterThan(a.cg); expect(sprint(b, 40)).toBeGreaterThan(sprint(a, 40) * 1.4);
    expect(a.wheelbase).toBeCloseTo(4.525); expect(a.cgZ).toBeLessThan(0);
  });
});
