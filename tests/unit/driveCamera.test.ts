import { describe, expect, it } from 'vitest';
import { BOARD_TIME, boardBlend, DRIVE_FOV, followStrength, FOLLOW_TURN, restDrive, stepDrive, stepTurn, type DriveInput } from '../../src/player/driveCamera';

const base: DriveInput = { speed: 0, turn: 0, base: 8, cabin: false, reduced: false };
const settle = (input: Partial<DriveInput>, hz = 60, seconds = 8) => {
  let state = restDrive();
  for (let i = 0; i < seconds * hz; i++) state = stepDrive(state, { ...base, ...input }, 1 / hz);
  return state;
};

describe('kamera za jízdy', () => {
  it('ve městě se drží blízko, ve vyšší rychlosti se oddálí a rozšíří záběr', () => {
    expect(settle({ speed: 5 })).toEqual(restDrive());
    const town = settle({ speed: 14 }), fast = settle({ speed: 38 });
    expect(town.fov).toBeGreaterThan(0.5);
    expect(town.fov).toBeLessThan(2);
    expect(fast.fov).toBeCloseTo(DRIVE_FOV, 2);
    expect(fast.distance).toBeCloseTo(1.6, 2);
  });

  it('nahlíží do zatáčky na její stranu a nejvýš o danou mez', () => {
    const left = settle({ speed: 10, turn: 0.4 }).lead;
    expect(left).toBeGreaterThan(0.06);
    expect(settle({ speed: 10, turn: -0.4 }).lead).toBeCloseTo(-left, 8);
    expect(settle({ speed: 10, turn: 3 }).lead).toBeLessThanOrEqual(0.14);
    expect(settle({ speed: 0, turn: 1 }).lead).toBe(0);
  });

  it('po srovnání volantu se vrátí za vozidlo do 1 s a nezhoupne se', () => {
    // 1 rad/s při 12 m/s je boční zrychlení 1,2 g, víc auto na ulici nezvládne
    const deg = 180 / Math.PI;
    for (const hz of [30, 60]) for (const turn of [0.2, 0.6, 1]) for (const ease of [0.2, 0.5, 1]) {
      const dt = 1 / hz;
      let heading = 0, yaw = 0, rate = 0, drive = restDrive(), start = 0, before = 0;
      for (let i = -6 * hz; i <= 3 * hz; i++) {
        const t = i * dt, now = t < 0 ? turn : turn * Math.max(0, 1 - t / ease);
        const delta = now * dt; heading += delta;
        // stejné pořadí jako v CameraRig: nejdřív stav jízdy, pak pohled
        rate = stepTurn(rate, delta, dt);
        drive = stepDrive(drive, { ...base, speed: 12, turn: rate }, dt);
        yaw += (heading + drive.lead + drive.lag - yaw) * (1 - Math.exp(-FOLLOW_TURN * dt));
        const off = (yaw - heading) * deg;
        if (i === -1) start = off;
        if (i < 0) continue;
        const at = `${turn} rad/s, srovnání ${ease} s, ${hz} Hz, ${t.toFixed(2)} s: ${off.toFixed(2)}°`;
        expect(off, at).toBeLessThan(start + 2);
        expect(off, at).toBeGreaterThan(-2);
        if (t >= ease + 1) expect(Math.abs(off), at).toBeLessThan(2);
        before = off;
      }
      expect(Math.abs(before)).toBeLessThan(0.1);
    }
  });

  it('při couvání se oddálí a zvedne, ale neotočí', () => {
    const back = settle({ speed: -4, turn: 0.6 });
    expect(back.reverse).toBeCloseTo(1, 3);
    expect(back.distance).toBeGreaterThan(1.5);
    expect(Math.abs(back.lead)).toBe(0);
    expect(back.fov).toBe(0);
  });

  it('v kabině mění jen mírně zorný úhel a při omezeném pohybu nic', () => {
    const cabin = settle({ speed: 38, turn: 0.4, cabin: true });
    expect(cabin.fov).toBeCloseTo(3, 2);
    expect([cabin.distance, cabin.lead, cabin.lag, cabin.reverse]).toEqual([0, 0, 0, 0]);
    expect(settle({ speed: 38, turn: 0.4, reduced: true })).toEqual(restDrive());
    expect(settle({ speed: -4, reduced: true })).toEqual(restDrive());
  });

  it('nezávisí na délce snímku', () => {
    const slow = settle({ speed: 30, turn: 0.3 }, 30, 1), quick = settle({ speed: 30, turn: 0.3 }, 144, 1);
    expect(slow.fov).toBeCloseTo(quick.fov, 6);
    expect(slow.distance).toBeCloseTo(quick.distance, 6);
    expect(slow.lead).toBeCloseTo(quick.lead, 6);
  });

  it('u stojícího vozidla nechá pohled, kam ho hráč otočil', () => {
    expect(followStrength(10, 0)).toBe(0);
    expect(followStrength(0.5, 10)).toBe(0);
    expect(followStrength(3, 10)).toBe(1);
    expect(followStrength(3, -4)).toBe(1);
  });

  it('nástup začíná na původním místě a skončí přesně u vozidla', () => {
    expect(boardBlend(0)).toBe(1);
    expect(boardBlend(BOARD_TIME / 2)).toBeCloseTo(0.5, 8);
    expect(boardBlend(BOARD_TIME)).toBe(0);
    expect(boardBlend(99)).toBe(0);
  });
});
