import { describe, expect, it } from 'vitest';
import { BMX_STEP, BmxMotion, type BmxInput, type BmxWorld } from '../../src/player/bmxMotion';
import { U_RAMP, uRampHeight } from '../../src/world/bmxCourse';

const flat: BmxWorld = { ground: () => ({ y: 0, water: false }), blocked: () => false, pumpTrack: () => false };
const neutral: BmxInput = { pedal: false, brake: false, steer: 0, jump: false, wheelie: false, pump: false };

describe('kinematika BMX', () => {
  it('na rovině zrychluje šlapáním, bez něj zpomaluje a brzda má výrazně větší účinek', () => {
    const pedalled = new BmxMotion(0, 0, 0, 0);
    for (let i = 0; i < 240; i++) pedalled.step({ ...neutral, pedal: true }, flat);
    expect(pedalled.speed).toBeGreaterThan(5.5);
    expect(pedalled.speed).toBeLessThanOrEqual(9.2);

    const coasting = new BmxMotion(0, 0, 0, 0);
    coasting.speed = pedalled.speed;
    for (let i = 0; i < 60; i++) coasting.step(neutral, flat);
    const braking = new BmxMotion(0, 0, 0, 0);
    braking.speed = pedalled.speed;
    for (let i = 0; i < 60; i++) braking.step({ ...neutral, brake: true }, flat);
    expect(coasting.speed).toBeGreaterThan(braking.speed);
    expect(braking.speed).toBeLessThan(5);
  });

  it('hop zrychlí jen s rozjezdem; trik se připíše až po čistém dopadu', () => {
    const m = new BmxMotion(0, 0, 0, 0);
    m.step({ ...neutral, jump: true }, flat);
    expect(m.phase).toBe('roll');
    m.speed = 5;
    m.step({ ...neutral, jump: true, trick: 'barspin' }, flat);
    expect(m.phase).toBe('air');
    expect(m.lastTrick).toBe('barspin');
    let landed: string | null = null;
    for (let i = 0; i < 120 && !landed; i++) {
      m.step(neutral, flat);
      landed = m.lastLanding;
    }
    expect(landed).toBe('clean');
    expect(m.phase).toBe('roll');
  });

  it('wheelie je trick až po udržení a přední kolo se čistě vrátí na zem', () => {
    const m = new BmxMotion(0, 0, 0, 0);
    m.speed = 3;
    let scored = false;
    for (let i = 0; i < 60; i++) {
      m.step({ ...neutral, wheelie: true }, flat);
      scored ||= m.lastTrick === 'wheelie';
    }
    expect(scored).toBe(true);
    expect(m.wheelieAngle).toBeGreaterThan(0.25);
    let clean = false;
    for (let i = 0; i < 30; i++) {
      m.step(neutral, flat);
      clean ||= m.lastLanding === 'clean';
    }
    expect(clean).toBe(true);
    expect(m.wheelieAngle).toBe(0);
  });

  it('pump přidá rychlost jen na klesající vlně pumptracku', () => {
    const slope: BmxWorld = {
      ground: (_x, z) => ({ y: z < 0 ? 0.1 : 0, water: false }),
      blocked: () => false,
      pumpTrack: () => true,
    };
    const pumped = new BmxMotion(0, 0, -0.01, 0);
    pumped.speed = 3; pumped.y = 0.1;
    const plain = new BmxMotion(0, 0, -0.01, 0);
    plain.speed = 3; plain.y = 0.1;
    pumped.step({ ...neutral, pump: true }, slope);
    plain.step(neutral, slope);
    expect(pumped.speed - plain.speed).toBeGreaterThan(0.35);
  });

  it('plynulý profil U-rampy zpomalí při výjezdu a odlepí kolo na horní hraně', () => {
    const ramp: BmxWorld = {
      ground: (x, z) => ({ y: uRampHeight(x, z) ?? 0, water: false }),
      blocked: () => false,
      pumpTrack: () => false,
    };
    const m = new BmxMotion(U_RAMP.x, 0.06, U_RAMP.z, Math.PI / 2);
    m.speed = 8;
    for (let i = 0; i < 180 && m.phase === 'roll'; i++) m.step({ ...neutral, pedal: true }, ramp);
    expect(m.phase).toBe('air');
    expect(m.x).toBeGreaterThan(U_RAMP.x + U_RAMP.flatHalf);
    expect(m.speed).toBeLessThan(8);
  });

  it('rychlý dopad nebo voda přeruší kombo a vyvolá pád', () => {
    const hard = new BmxMotion(0, 0.1, 0, 0);
    hard.phase = 'air'; hard.vy = -7.5; hard.speed = 4;
    hard.step(neutral, flat);
    expect(hard.phase).toBe('fall');
    expect(hard.crashed).toBe(true);

    const water: BmxWorld = { ...flat, ground: () => ({ y: -2, water: true }) };
    const splash = new BmxMotion(0, 0, 0, 0);
    splash.speed = 4;
    splash.step(neutral, water);
    expect(splash.phase).toBe('fall');
  });

  it('stejný počet pevných kroků nedá jiný výsledek podle FPS', () => {
    const replay = (hz: number) => {
      const m = new BmxMotion(0, 0, 0, 0);
      let acc = 0;
      for (let frame = 0; frame < hz * 2; frame++) {
        acc += 1 / hz;
        while (acc + 1e-10 >= BMX_STEP) {
          acc -= BMX_STEP;
          m.step({ ...neutral, pedal: true, steer: 0.2 }, flat);
        }
      }
      return [m.x, m.z, m.h, m.speed];
    };
    expect(replay(30)).toEqual(replay(60));
    expect(replay(60)).toEqual(replay(120));
  });
});

it('pomalým šlapáním se zdí projet nedá', () => {
  // jako `Collision.resolve`: zásah jen do 0,27 m od zdi na z = 3
  const wall: BmxWorld = { ...flat, blocked: (_x, z) => Math.abs(z - 3) < 0.27 };
  for (const start of [2, 2.6]) {
    const m = new BmxMotion(0, 0, start, 0);
    for (let i = 0; i < 60 * 30; i++) m.step({ ...neutral, pedal: i % 30 < 20 }, wall);
    expect(m.z).toBeLessThanOrEqual(2.73);
  }
});
