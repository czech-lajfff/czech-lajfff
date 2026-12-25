import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { DT, carRig, ground, type Rig } from '../lib/car-rig';
import { SteerFilter, shapeSteer, steerLimit, type SteerDevice } from '../../src/physics/car/carControl';
import { FAMILY_CAR, GRIP, LAT, TALL_VAN, tyre, wheelSteer, type CarModel, type Grip } from '../../src/physics/car/carModel';

const KMH = 1 / 3.6, G = 9.80665, DEG = 180 / Math.PI;
beforeAll(() => RAPIER.init());

/** ustálená rychlost na rovině, pružení v klidu */
function cruise(model: CarModel, grip: Grip, kmh: number): Rig {
  const r = carRig(model, ground(grip), kmh * KMH);
  r.run(0.5, () => { r.body.setLinvel({ x: 0, y: r.body.linvel().y, z: kmh * KMH }, true); });
  r.car.reset(kmh * KMH);
  return r;
}
const keep = (r: Rig, kmh: number): void => { r.input.pedal = Math.max(-1, Math.min(1, kmh * KMH - r.car.forward)); };
const yawRate = (r: Rig): number => r.body.angvel().y;
const straight = (r: Rig): boolean => Math.abs(yawRate(r)) < 0.03 && Math.abs(r.car.slide) < 0.02;
function stopDistance(grip: Grip, kmh: number): number {
  const r = cruise(FAMILY_CAR, grip, kmh), z = r.body.translation().z;
  r.input.pedal = -1; r.run(20, () => r.car.forward < 0.2);
  return r.body.translation().z - z;
}

describe('skutečné hodnoty', () => {
  // ADAC Octavia: 35,1 m; mokro a sníh rozpětí testů pneumatik (docs/PHYSICS.md)
  it.each([
    ['100–0 sucho', GRIP.asphaltDry, 100, 33, 38], ['80–0 mokro', GRIP.asphaltWet, 80, 32, 40],
    ['50–0 sníh, zimní', GRIP.snow, 50, 26, 30], ['50–0 sníh, letní', GRIP.snowSummerTyres, 50, 44, 51],
  ] as const)('brzdná dráha %s', (_n, grip, kmh, min, max) => {
    const d = stopDistance(grip, kmh);
    expect(d).toBeGreaterThan(min); expect(d).toBeLessThan(max);
  });
  it('bez ABS brzdí na suchu hůř', () => {
    const r = cruise(FAMILY_CAR, GRIP.asphaltDry, 100), z = r.body.translation().z;
    r.car.assists = false; r.input.pedal = -1; r.run(20, () => r.car.forward < 0.2);
    expect(r.body.translation().z - z).toBeGreaterThan(stopDistance(GRIP.asphaltDry, 100) * 1.1);
  });
  it('zrychlení 0–100 za 8,6 s a 60–100 za 4,8 s (± 0,8 s)', () => {
    const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry)); r.run(1);
    r.input.pedal = 1;
    const to60 = r.run(20, () => r.car.forward > 60 * KMH), rest = r.run(20, () => r.car.forward > 100 * KMH);
    expect(Math.abs(to60 + rest - 8.6)).toBeLessThan(0.8); expect(Math.abs(rest - 4.8)).toBeLessThan(0.8);
  });
  // zablokovaná zadní náprava brzdí jen svým zatížením (při brzdění 41–46 % váhy), k tomu valení a motor na předních kolech
  it.each([['sucho', GRIP.asphaltDry, 4.1], ['mokro', GRIP.asphaltWet, 2.9], ['sníh', GRIP.snow, 1.95]] as const)('ruční brzda v přímém směru, %s: zpomalení odpovídá zatížení zadní nápravy a tření', (_n, grip, want) => {
    const slow = (handbrake: boolean): { a: number; rear: number; r: Rig } => {
      const r = cruise(FAMILY_CAR, grip, 32); r.input.handbrake = handbrake; r.run(0.3);
      const v = r.car.forward; let rear = 0, all = 0;
      const t = r.run(0.8, () => { for (const w of r.car.wheels) { all += w.load; if (!w.front) rear += w.load; } });
      return { a: (v - r.car.forward) / t, rear: rear / all, r };
    };
    const coast = slow(false), hand = slow(true), [fl, , rl, rr] = hand.r.car.wheels;
    expect(rl.spin).toBe(0); expect(rr.spin).toBe(0); expect(fl.spin * FAMILY_CAR.wheelR / hand.r.car.forward).toBeGreaterThan(0.97);
    expect(coast.a).toBeLessThan(0.6);
    expect(Math.abs(hand.a - coast.a - grip.slide * hand.rear * G)).toBeLessThan(0.15);
    expect(Math.abs(hand.a - want)).toBeLessThan(0.15);
  });
  it.each([['sucho', GRIP.asphaltDry, 4], ['mokro', GRIP.asphaltWet, 6], ['sníh', GRIP.snow, 13]] as const)('prokluz při rozjezdu, %s: jemný plyn málo, plný drží regulace u vrcholu, bez ní se kola protočí', (_n, grip, gentle) => {
    const slip = (pedal: number, assists = true): number => {
      const r = carRig(FAMILY_CAR, ground(grip)); r.run(1); r.car.assists = assists; r.input.pedal = pedal;
      let sum = 0, n = 0; r.run(15, () => { if (r.car.forward > 4) { sum += r.car.axleSpin(true) * FAMILY_CAR.wheelR / r.car.forward - 1; n++; } return r.car.forward > 5; });
      return sum / n * 100;
    };
    expect(slip(0.2)).toBeLessThan(gentle);
    const full = slip(1); expect(full).toBeGreaterThan(8); expect(full).toBeLessThan(15);
    expect(slip(1, false)).toBeGreaterThan(50);
  });
  it('průměr otáčení po stopě vnějšího kola 10,4 m (výrobce, ± 0,4 m)', () => {
    const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry)); r.input.steer = 1;
    let minX = 1e9, maxX = -1e9;
    r.run(4, () => keep(r, 6));
    r.run(25, () => {
      keep(r, 6);
      const w = r.car.wheels[1], h = r.heading(), X = r.body.translation().x + (w.x - 0.1) * Math.cos(h) + w.z * Math.sin(h);
      minX = Math.min(minX, X); maxX = Math.max(maxX, X);
    });
    expect(Math.abs(maxX - minX - 10.4)).toBeLessThan(0.4);
  });
  it.each([[FAMILY_CAR, GRIP.asphaltDry, 0.85, 0.95], [FAMILY_CAR, GRIP.asphaltWet, 0.52, 0.63], [FAMILY_CAR, GRIP.snow, 0.22, 0.29], [TALL_VAN, GRIP.asphaltDry, 0.8, 0.95]])('boční zrychlení v ustálené zatáčce %#', (m, grip, min, max) => {
    const r = cruise(m, grip, 70); r.input.steer = 1;
    let sum = 0, n = 0; r.run(2, () => keep(r, 70)); r.run(2, () => { keep(r, 70); sum += yawRate(r) * r.car.forward / G; n++; });
    expect(sum / n).toBeGreaterThan(min); expect(sum / n).toBeLessThan(max);
  });
});

describe('pocit z jízdy', () => {
  it('klávesa nabíhá plynule, zpět na střed jde rychleji a při 130 km/h pomaleji než ve městě', () => {
    const time = (from: number, raw: number, speed: number): number => {
      const f = new SteerFilter(); f.value = from; let t = 0;
      while (Math.abs(f.value - raw) > 1e-6 && t < 2) { const a = f.value; f.step(raw, 'keys', speed, DT); expect(Math.abs(f.value - a)).toBeLessThanOrEqual(0.1001); t += DT; }
      return t;
    };
    expect(time(0, 1, 10 * KMH)).toBeCloseTo(0.25, 1);
    expect(time(0, 1, 130 * KMH)).toBeGreaterThan(0.4);
    expect(time(1, 0, 130 * KMH)).toBeLessThan(0.2);
  });
  it('páčka má mrtvou zónu, jemný střed a plný kraj; neplatný vstup je nula', () => {
    for (const d of ['gamepad', 'touch'] as const) {
      expect(shapeSteer(0.07, d)).toBe(0); expect(shapeSteer(0.5, d)).toBeLessThan(0.35); expect(shapeSteer(-1, d)).toBe(-1); expect(shapeSteer(3, d)).toBe(1); expect(shapeSteer(NaN, d)).toBe(0);
      let last = 0; for (let x = 0; x <= 1; x += 0.02) { const y = shapeSteer(x, d); expect(y).toBeGreaterThanOrEqual(last); last = y; }
    }
  });
  it.each(['keys', 'gamepad', 'touch'] as const)('%s: auto odpoví do 0,45 s a volant neskáče', (device: SteerDevice) => {
    const r = cruise(FAMILY_CAR, GRIP.asphaltDry, 50); r.input.device = device; r.input.steer = 1;
    let steer = r.car.steer, jump = 0;
    const t = r.run(1, () => { jump = Math.max(jump, Math.abs(r.car.steer - steer)); steer = r.car.steer; return yawRate(r) * r.car.forward > 0.63 * 1.25 * LAT * G; });
    expect(t).toBeLessThan(0.45); expect(jump * DEG).toBeLessThan(5);
  });
  it('mez řízení s rychlostí plynule klesá a drží kola u vrcholu přilnavosti', () => {
    let last = Infinity;
    for (let v = 0; v < 60; v += 0.5) { const a = steerLimit(FAMILY_CAR, v, GRIP.asphaltDry); expect(a).toBeLessThanOrEqual(last + 1e-9); expect(a).toBeGreaterThan(0.02); last = a; }
    const r = cruise(FAMILY_CAR, GRIP.asphaltDry, 90); r.input.steer = 1; r.run(2, () => keep(r, 90));
    expect(Math.max(...r.car.wheels.filter((w) => w.front).map((w) => Math.abs(w.angle))) * DEG).toBeLessThan(10);
  });
  it.each([GRIP.asphaltDry, GRIP.asphaltWet, GRIP.settWet, GRIP.snow])('po puštění volantu se auto samo srovná (%o)', (grip) => {
    for (const kmh of [50, 90, 130]) {
      const r = cruise(FAMILY_CAR, grip, kmh); r.input.steer = -1; r.run(2, () => keep(r, kmh));
      expect(Math.abs(r.car.slide) * DEG).toBeLessThan(9);
      r.input.steer = 0; expect(r.run(3, () => straight(r))).toBeLessThan(2.4);
    }
  });
  it('rovně drží stopu i při plném plynu a brzdě', () => {
    for (const pedal of [1, -1]) {
      const r = cruise(FAMILY_CAR, GRIP.asphaltWet, 80); r.input.pedal = pedal; r.run(3, () => r.car.forward < 0.2);
      expect(Math.abs(r.body.translation().x)).toBeLessThan(0.05);
    }
  });
  it.each([[GRIP.asphaltDry, 60], [GRIP.asphaltWet, 60], [GRIP.settWet, 50], [GRIP.snow, 50]])('ruční brzda: smyk nad 15°, nejvýš 50°, bez hodin a s návratem (%o)', (grip, kmh) => {
    const r = cruise(FAMILY_CAR, grip, kmh); r.input.steer = 1; r.run(0.4); r.input.handbrake = true;
    let slide = 0; r.run(1.5, () => { slide = Math.max(slide, Math.abs(r.car.slide)); });
    expect(slide * DEG).toBeGreaterThan(15); expect(slide * DEG).toBeLessThan(50);
    Object.assign(r.input, { handbrake: false, steer: 0, pedal: 0.5 });
    expect(r.run(4, () => straight(r))).toBeLessThan(2.5); expect(r.car.forward).toBeGreaterThan(2);
  });
  it('stejný vstup dá na bit stejnou jízdu', () => {
    const go = (): string => { const r = cruise(FAMILY_CAR, GRIP.asphaltDry, 80); r.run(4, () => { r.input.steer = Math.sin(r.t * 3); keep(r, 80); }); return JSON.stringify([r.body.translation(), r.body.rotation()]); };
    expect(go()).toBe(go());
  });
});

describe('stabilita', () => {
  it.each([FAMILY_CAR, TALL_VAN])('slalom a prudké přehození volantu auto nepřevrátí (%#)', (m) => {
    for (const grip of [GRIP.asphaltDry, GRIP.snow]) for (const kmh of [50, 90, 130]) for (const period of [0.8, 1.6, 3]) {
      const r = cruise(m, grip, kmh); let tilt = 0;
      r.run(6, () => { r.input.steer = Math.sin(r.t * 2 * Math.PI / period) > 0 ? 1 : -1; r.input.handbrake = r.t % 2 > 1.7; r.input.pedal = 0.5; tilt = Math.max(tilt, r.tilt()); });
      expect(tilt * DEG).toBeLessThan(8);
    }
  });
  it('přejezd ze sucha na led jednou stranou auto neroztočí', () => {
    const r = carRig(FAMILY_CAR, ground((x) => x > 0 ? GRIP.asphaltDry : GRIP.snowSummerTyres), 80 * KMH);
    r.run(0.5); r.input.pedal = -1; let turn = 0; r.run(8, () => { turn = Math.max(turn, Math.abs(r.heading())); return r.car.forward < 0.3; });
    expect(turn * DEG).toBeLessThan(20);
  });
  it('po skoku přes vlnu dopadne na kola', () => {
    const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry, (_x, z) => z > 20 && z < 32 ? 1.2 * (1 - Math.cos((z - 20) / 12 * 2 * Math.PI)) / 2 : 0), 70 * KMH);
    let air = 0, rebound = 0, landed = false;
    r.run(6, () => { if (!r.car.grounded) air++; if (air > 5 && r.car.grounded === 4) landed = true; if (landed) rebound = Math.max(rebound, r.body.translation().y - FAMILY_CAR.cg); });
    expect(air).toBeGreaterThan(5); expect(rebound).toBeLessThan(0.6); expect(r.tilt() * DEG).toBeLessThan(1); expect(r.car.grounded).toBe(4);
  });
  it('stojí bez rozkmitání na rovině i ve svahu 12 %', () => {
    for (const slope of [0, 0.12]) {
      const r = carRig(FAMILY_CAR, ground(GRIP.asphaltDry, (_x, z) => slope * z)); r.run(3);
      const a = { ...r.body.translation() }; r.run(5); const b = r.body.translation();
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeLessThan(0.1);
    }
  });
  it('po zastavení brzda přejde do zpátečky a couvá nejvýš 35 km/h', () => {
    const r = cruise(FAMILY_CAR, GRIP.asphaltDry, 30); r.input.pedal = -1; r.run(12);
    expect(r.car.forward).toBeLessThan(-5); expect(r.car.forward).toBeGreaterThan(-35 * KMH);
  });
});

it('pneumatika má vrchol v jedničce a za ním pozvolna klesá; vnitřní kolo zatáčí víc', () => {
  expect(tyre(1, 0.7)).toBeCloseTo(1); expect(tyre(0.5, 0.7)).toBeLessThan(1); expect(tyre(2, 0.7)).toBeGreaterThan(0.85); expect(tyre(40, 0.7)).toBeCloseTo(0.7);
  expect(wheelSteer(FAMILY_CAR, 0.4, 1)).toBeGreaterThan(wheelSteer(FAMILY_CAR, 0.4, -1));
  expect(wheelSteer(FAMILY_CAR, -0.4, -1)).toBeLessThan(wheelSteer(FAMILY_CAR, -0.4, 1));
});
