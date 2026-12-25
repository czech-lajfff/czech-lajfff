import { describe, expect, it } from 'vitest';
import { SKI_MIN_CLIMATE_COVER, SKI_MIN_SNOW_CM, SkiMotion, publicSkiPark, skiAcceleration, skiCycle, skiPole, skiSnowReady, skiTechnique, skiTurnRate, type SkiWorld } from '../../src/player/skiMotion';
import { SkiSurface } from '../../src/player/skiSurface';
import { LANE_SIDE, LaneGuide, laneAt, laneSide, laneTurn, offsetLine, onTrodden } from '../../src/player/skiLane';

const flat: SkiWorld = { height: () => 0, inside: () => true, blocked: () => false };

describe('cross-country skiing', () => {
  it('requires 10 cm of measured snow in real weather and near-full cover in the climate model', () => {
    expect(skiSnowReady(9.9, 1, true)).toBe(false);
    expect(skiSnowReady(SKI_MIN_SNOW_CM, 0, true)).toBe(true);
    expect(skiSnowReady(null, 1, true)).toBe(false);
    expect(skiSnowReady(null, SKI_MIN_CLIMATE_COVER - 0.001, false)).toBe(false);
    expect(skiSnowReady(null, SKI_MIN_CLIMATE_COVER, false)).toBe(true);
  });

  it('uses mapped, documented park names rather than arbitrary city coordinates', () => {
    for (const name of ['park Ladronka', 'Královská obora', 'Letenské sady', 'Obora Hvězda']) expect(publicSkiPark(name)).toBe(true);
    for (const name of [undefined, 'Park U Lávky', 'Stadium', '']) expect(publicSkiPark(name)).toBe(false);
  });

  it('separates classic stride, double pole, downhill glide and snowplow', () => {
    expect(skiTechnique({ push: 1, doublePole: false, plow: false }, 0)).toBe('classic');
    expect(skiTechnique({ push: 1, doublePole: true, plow: false }, 0)).toBe('double');
    expect(skiTechnique({ push: 0, doublePole: false, plow: false }, 1)).toBe('downhill');
    expect(skiTechnique({ push: 0, doublePole: true, plow: true }, 1)).toBe('plow');
  });

  it('accelerates with a kick, coasts downhill, and brakes with a snowplow', () => {
    const classic = new SkiMotion(0, 0, 0, 0), double = new SkiMotion(0, 0, 0, 0);
    for (let i = 0; i < 60; i++) {
      classic.step({ push: 1, turn: 0, plow: false, doublePole: false }, flat);
      double.step({ push: 1, turn: 0, plow: false, doublePole: true }, flat);
    }
    expect(classic.speed).toBeGreaterThan(0.5);
    expect(double.speed).toBeGreaterThan(classic.speed);

    const hill = new SkiMotion(0, 0, 0, 0);
    const downhill = { ...flat, height: (_x: number, z: number) => -0.12 * z };
    for (let i = 0; i < 60; i++) hill.step({ push: 0, turn: 0, plow: false, doublePole: false }, downhill);
    expect(hill.speed).toBeGreaterThan(0.5);
    expect(skiAcceleration(0, 3, 0, true, false)).toBeLessThan(-4);
  });

  it('follows the edge of a path instead of stopping dead, and positive steering turns left', () => {
    const lane: SkiWorld = { ...flat, inside: (x) => Math.abs(x) < 1.2 };
    const m = new SkiMotion(0, 0, 0, 0.3);
    for (let i = 0; i < 600; i++) m.step({ push: 1, turn: 0, plow: false, doublePole: false }, lane);
    expect(m.z).toBeGreaterThan(20);
    expect(Math.abs(m.x)).toBeLessThan(1.2);

    const left = new SkiMotion(0, 0, 0, 0);
    for (let i = 0; i < 60; i++) left.step({ push: 1, turn: 1, plow: false, doublePole: false }, flat);
    // +z je jih, levá ruka jezdce míří na východ (+x)
    expect(left.x).toBeGreaterThan(0);
  });

  it('does not cross an unmapped park edge or a blocked point', () => {
    const motion = new SkiMotion(0, 0, 0, 0);
    motion.step({ push: 1, turn: 0, plow: false, doublePole: false }, { ...flat, inside: (_x, z) => z < 0 });
    expect(motion.z).toBe(0);
    expect(motion.speed).toBe(0);

    const obstacle = new SkiMotion(0, 0, 0, 0);
    obstacle.step({ push: 1, turn: 0, plow: false, doublePole: false }, { ...flat, blocked: () => true });
    expect(obstacle.z).toBe(0);
    expect(obstacle.speed).toBe(0);
  });

  it('keeps a planted pole tip fixed to the snow and swings the arms and poles in one cycle', () => {
    for (const technique of ['classic', 'double'] as const) for (const side of [0, 1]) {
      let planted = 0, swinging = 0, last = Number.NaN;
      for (let d = 10; d < 16; d += 0.01) {
        const pole = skiPole(d, technique, side), world = d + pole.ahead;
        if (pole.lift === 0) { if (!Number.isNaN(last)) expect(world).toBeCloseTo(last, 6); last = world; planted++; } else { last = Number.NaN; swinging++; expect(pole.lift).toBeGreaterThan(0); }
        // návaznost mezi zapíchnutím a švihem
        expect(Math.abs(skiPole(d + 1e-4, technique, side).ahead - pole.ahead)).toBeLessThan(0.002);
      }
      expect(planted).toBeGreaterThan(150);
      expect(swinging).toBeGreaterThan(150);
    }
    const left = skiPole(5, 'classic', 0), half = skiPole(5.9, 'classic', 1);
    expect(half.ahead).toBeCloseTo(left.ahead, 6);
    expect(skiCycle(1.8, 'classic')).toBeCloseTo(0, 6);
    expect(skiPole(5, 'double', 0)).toEqual(skiPole(5, 'double', 1));
    expect(skiPole(5, 'downhill', 0).lift).toBeGreaterThan(0);
  });

  it('step-turns on the spot and steers slower once gliding', () => {
    expect(skiTurnRate(0)).toBeGreaterThan(1);
    expect(skiTurnRate(0.8)).toBeLessThan(0.5);
    expect(skiTurnRate(4)).toBeCloseTo(0.81, 6);
  });

  it('rests on the drawn path surface, not on the terrain below it', () => {
    // pás 0–10 m se sklonem a svislý obrubník, který se nepočítá
    const position = new Float32Array([0, 1.05, 0, 2, 1.05, 0, 2, 1.15, 10, 0, 1.15, 10, 0, 1.6, 0]), index = new Uint32Array([0, 1, 2, 0, 2, 3, 0, 4, 3]);
    const surface = new SkiSurface([null, { position, index }]);
    expect(surface.heightAt(1, 5, 1)).toBeCloseTo(1.1, 5);
    expect(surface.heightAt(1, 9.99, 1)).toBeCloseTo(1.15, 3);
    expect(surface.heightAt(3, 5, 1)).toBe(1);
    expect(surface.heightAt(1, 5, 0.5)).toBe(0.5); // můstek vysoko nad terénem
    expect(new SkiSurface([]).heightAt(1, 5, 2)).toBe(2);
  });

  it('leaves the trodden path for the snow beside it, on either side and in either direction', () => {
    const paths = [{ t: 'footway', w: 3, p: [0, -50, 0, 200] }, { t: 'cycleway', w: 3, p: [20, -50, 20, 200] }];
    expect(onTrodden(paths, 1.4, 0)).toBe(true);
    expect(onTrodden(paths, 1.5 + LANE_SIDE, 0)).toBe(false);
    expect(onTrodden(paths, 20, 0)).toBe(false);
    expect(laneAt(paths, 0, 0, Math.PI / 2)).toBeNull(); // napříč cestou ho nic nevede
    for (const [x, yaw, end] of [[0, 0, -1], [0, Math.PI, 1], [1, 0, 1], [-1, 0, -1], [1, Math.PI, 1]]) {
      const world: SkiWorld = { ...flat, lane: (px, pz, h) => { const l = laneAt(paths, px, pz, h); return l ? laneTurn(l, h, laneSide(l) * (l.half + LANE_SIDE)) : 0; } };
      const m = new SkiMotion(x, 0, yaw === 0 ? 0 : 190, yaw);
      let bare = 0;
      for (let i = 0; i < 1200; i++) {
        const before = m.x;
        m.step({ push: 1, turn: 0, plow: false, doublePole: false }, world);
        expect(Math.abs(m.x - before)).toBeLessThan(0.05);
        if (onTrodden(paths, m.x, m.z)) bare = m.distance;
      }
      expect(bare).toBeLessThan(9);
      expect(m.x).toBeCloseTo(end * (1.5 + LANE_SIDE), 1);
    }
    // u osy úzké cesty (objíždění překážky) se strana nepřepne
    const near = { yaw: 0, lat: 0.1, half: 0.5 };
    expect([laneSide(near), laneSide(near, 1), laneSide({ ...near, lat: -0.4 }, 1)]).toEqual([-1, 1, -1]);
    // vlastní zatáčení má přednost
    const own = new SkiMotion(0, 0, 0, 0);
    own.speed = 2;
    own.step({ push: 1, turn: 1, plow: false, doublePole: false }, { ...flat, lane: () => -1 });
    expect(own.yaw).toBeGreaterThan(0);
  });

  it('keeps its side when it passes a long obstacle on a narrow path', () => {
    const paths = [{ t: 'path', w: 1, p: [0, -50, 0, 200] }], offset = 0.5 + LANE_SIDE;
    for (const side of [1, -1]) {
      const guide = new LaneGuide(), blocked = (x: number, z: number) => Math.abs(x - side * offset) < 0.6 && z > 25 && z < 45;
      const world: SkiWorld = { ...flat, blocked, lane: (x, z, yaw) => guide.steer(paths, x, z, yaw, (px, pz) => !blocked(px, pz)) };
      const m = new SkiMotion(side * offset, 0, 0, 0);
      let nearest = offset;
      for (let i = 0; i < 1200; i++) {
        m.step({ push: 1, turn: 0, plow: false, doublePole: false }, world);
        nearest = Math.min(nearest, m.x * side);
      }
      expect(nearest).toBeLessThan(0.25); // podél překážky jel u osy cesty, kde se strana bez paměti přepne na pravou
      expect(m.z).toBeGreaterThan(60);
      expect(m.x).toBeCloseTo(side * offset, 1); // a vrátil se na svou stranu
    }
  });

  it('goes around an obstacle instead of stopping dead in front of it', () => {
    const m = new SkiMotion(0, 0, 0, 0);
    for (let i = 0; i < 600; i++) m.step({ push: 1, turn: 0, plow: false, doublePole: false }, { ...flat, blocked: (x, z) => Math.hypot(x - 0.1, z - 8) < 0.4 });
    expect(m.z).toBeGreaterThan(12);
  });

  it('keeps the groomed line at a constant distance around a corner', () => {
    expect(offsetLine([0, 0, 0, 10], -2)).toEqual([-2, 0, -2, 10]); // jízda na jih, vpravo je západ
    const bend = offsetLine([0, 0, 0, 10, 10, 10], 1);
    expect(bend[2]).toBeCloseTo(1, 6); expect(bend[3]).toBeCloseTo(9, 6);
    expect(offsetLine([1, 1, 1, 1], 1)).toEqual([]);
  });
});
