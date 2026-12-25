import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { prefix, SPEED, steer, terrainGap, TURN } from '../../tools/ipr-3d/anezsky-corner.mjs';

const eye = new Vector3(), end = new Vector3(0, 0, 10);
const open = () => 100;
const frame = { eye, end, before: open, wanted: open, elapsed: 1 / 60 };
const reach = (gap, a, b, r) => prefix(a, b, r, gap);
const start = () => steer(null, frame, reach);

describe('Anežský klášter – směr ramene', () => {
  it('neprojde mezi vzorky, ani když jsou oba konce volné', () => {
    const gap = p => Math.abs(p.z - 4.725);
    expect(prefix(eye, end, .5, gap)).toBeCloseTo(4.225);
    expect(prefix(eye, eye, .48, () => .47)).toBe(-1);
    expect(prefix(eye, end, .5, () => NaN)).toBe(-1);
    expect(prefix(eye, end, .5, () => .501)).toBeLessThan(.1);
  });

  it('chrání vyšší z bilineárního a trojúhelníkového povrchu i okraj výřezu', () => {
    const heights = new Float32Array(13 * 14);
    const gap = () => terrainGap({ heights, cell: 10, x0: 70, z0: -630, nx: 13 });
    const center = new Vector3(85, 1, -615);
    heights[14] = heights[28] = 2;
    expect(gap()(center)).toBeLessThan(0); // úhlopříčka ve výšce 2
    heights[14] = heights[28] = 0;
    heights[15] = heights[27] = 2;
    expect(gap()(center)).toBe(0); // CPU 1, GPU 0
    expect(gap()(new Vector3(190, 15, -615))).toBeLessThan(0);
  });

  it('při stejném vstupu uhne před rohem jen díky dosavadní rychlosti oka', () => {
    const wall = p => Math.hypot(Math.max(0, .66 - p.x), Math.max(0, 5 - p.z));
    const input = { ...frame, eye: new Vector3(.02, 0, 0), end: new Vector3(.02, 0, 10),
      before: wall, wanted: wall };
    const previous = steer(null, { ...frame, before: wall, wanted: wall }, reach);
    const result = steer(previous, input, reach);
    expect(result.direction.x).toBeLessThan(0);
    expect(steer(previous, input, reach, false).direction.x).toBe(0);
    expect(previous.camera.toArray()).toEqual([0, 0, 10]);
  });

  it.each([30, 60])('otočí se i do protisměru a po změně zoomu se vrátí při %i Hz', hz => {
    let last = start();
    for (let i = 0; i < hz * 4; i++) {
      const target = new Vector3(0, 0, i < hz ? -3 : -10);
      const f = steer(last, { ...frame, end: target, elapsed: 1 / hz }, reach);
      expect(f.direction.angleTo(last.direction)).toBeLessThanOrEqual(TURN / hz + 1e-8);
      expect(f.jump).toBeLessThanOrEqual(SPEED / hz + 1e-8);
      expect(f.distance - last.distance).toBeGreaterThanOrEqual(-12 / hz - 1e-8);
      expect(f.distance - last.distance).toBeLessThanOrEqual(6 / hz + 1e-8);
      last = f;
    }
    expect(last.camera.distanceTo(new Vector3(0, 0, -10))).toBeLessThan(1e-8);
  });

  it('nezapočítá pauzu do rychlosti ani nedohání ušlý čas', () => {
    const input = { ...frame, end: new Vector3(10, 0, 0) };
    expect(steer(start(), { ...input, elapsed: 0 }, reach).jump).toBe(0);
    expect(steer(start(), { ...input, elapsed: 5 }, reach).jump).toBeLessThanOrEqual(.05 * SPEED);
    expect(() => steer(start(), { ...input, elapsed: NaN }, reach)).toThrow();
  });

  it('přepne až po zasunutí a vrací se jen k volnému cíli', () => {
    const wall = p => 4.5 - p.z;
    let last = start();
    for (const wanted of [wall, open]) {
      for (let i = 0; i < 70; i++) {
        const f = steer(last, { ...frame, before: last.visible, wanted }, reach);
        if (f.visible === wall) expect(f.camera.z).toBeLessThanOrEqual(4 + 1e-8);
        last = f;
      }
      expect(last.visible).toBe(wanted);
      expect(last.distance).toBeCloseTo(wanted === wall ? 4 : 10);
    }
  });

  it('při ztrátě prostoru ani neprůchozí spojnici nevydá polohu', () => {
    const previous = start();
    const wall = p => Math.abs(4.5 - p.z);
    const blocked = steer(previous, { ...frame, before: wall, wanted: wall }, reach);
    expect(blocked.rejected).toBeTruthy();
    expect(blocked.camera).toBeUndefined();
    expect(steer(previous, frame, (s, a, b, r) => a === previous.camera ? -1 : reach(s, a, b, r)).rejected).toBeTruthy();
    expect(steer(previous, frame, () => NaN).rejected).toBeTruthy();
  });
});
