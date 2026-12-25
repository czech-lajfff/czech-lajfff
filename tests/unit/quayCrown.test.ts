import { describe, expect, it } from 'vitest';
import { shoreSpans } from '../../src/world/embankment';
import { liftQuayStreet, quayCrown, RAMP, streetWall } from '../../src/world/quayCrown';
import { sampleHeight } from '../../src/world/heightfield';
import type { TerrainData } from '../../src/data/types';
import { STREET_WALLS } from '../../src/world/streetLevels';

// řeka 400 × 60 m, zeď na horním břehu; ulice stoupá na východ, svah za zdí má každých 30 m proláklinu
const river = [0, 0, 400, 0, 400, 60, 0, 60];
const walls = [...shoreSpans(river, (_x, z) => z === 0).values()].flat();
const street = (x: number) => 4 + x * 0.005;
const terrain = () => {
  const nx = 51, nz = 21, heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = -50 + i * 10, z = -100 + j * 10;
    heights[j * nx + i] = z >= 0 ? -3 : z === -10 && i % 3 === 0 ? 1.5 : street(x);
  }
  return { nx, nz, x0: -50, z0: -100, cell: 10, heights } as unknown as TerrainData;
};

describe('koruna nábřežní zdi', () => {
  it('drží sklon ulice místo proláklin svahu', () => {
    const data = terrain(), crown = quayCrown(walls, (x, z) => sampleHeight(data, x, z));
    // na koncích klesá na výšku souše
    const s = walls.map((w) => w.a.s).filter((v) => v >= RAMP && v <= 400 - RAMP).sort((a, b) => a - b), ys = s.map((v) => crown(v));
    ys.slice(1).forEach((y, i) => expect(Math.abs(y - ys[i])).toBeLessThan(0.15));
    for (const w of walls) if (w.a.x > 60 && w.a.x < 340) expect(Math.abs(crown(w.a.s) - street(w.a.x))).toBeLessThan(0.4);
  });
  it('zvedne jen souš těsně za zdí, dno ani vzdálenější ulici ne', () => {
    const data = terrain(), before = data.heights.slice(), crown = quayCrown(walls, (x, z) => sampleHeight(data, x, z));
    expect(liftQuayStreet(data, walls, crown)).toBeGreaterThan(5);
    data.heights.forEach((h, k) => {
      const j = Math.floor(k / data.nx), z = data.z0 + j * data.cell;
      expect(h).toBeGreaterThanOrEqual(before[k]);
      if (z > 0 || z < -14) expect(h).toBe(before[k]);
    });
    expect(sampleHeight(data, 130, -10)).toBeGreaterThan(3.8);
  });
  it('náplavku vedle holé zdi nechá být', () => {
    const data = terrain(), quay = walls.map((w) => w.a.x + w.b.x > 400 ? { ...w, width: 8 } : w);
    // od x = 200 leží pod zdí nízká náplavka; uzel x = 206 je od konce holé zdi blíž než 14 m
    data.x0 = -54;
    for (let i = 0; i < data.nx; i++) for (const j of [8, 9]) if (data.x0 + i * data.cell > 200) data.heights[j * data.nx + i] = -1.9;
    const before = data.heights.slice();
    expect(liftQuayStreet(data, quay, () => 3.7)).toBeGreaterThan(0);
    data.heights.forEach((h, k) => { if (data.x0 + (k % data.nx) * data.cell > 200) expect(h).toBe(before[k]); });
  });
  it('bez zdí nic nezvedá', () => {
    const data = terrain(), before = data.heights.slice();
    expect(liftQuayStreet(data, [], quayCrown([], () => 0))).toBe(0);
    expect(data.heights).toEqual(before);
  });
  it('drží výšku ulice hned za zdí a mimo ni klesne', () => {
    const y = streetWall([0, 100, 6, 0, 120, 7, 0, 200, 5, 8, 100, 2]);
    expect(y(110)).toBeCloseTo(6.5);
    expect(y(100, 8)).toBe(2);
    // za koncem klesá 1 : 2, v mezeře delší než 32 m koruna patří zase svahu
    expect(y(130)).toBeCloseTo(2);
    expect(y(160)).toBe(-Infinity);
    expect(y(110, 5)).toBe(-Infinity);
    expect(streetWall([])(100)).toBe(-Infinity);
  });
  it('vydaná data jdou podle staničení a ulice u zdi neskáče', () => {
    expect(STREET_WALLS.length % 3).toBe(0);
    expect(STREET_WALLS.length).toBeGreaterThan(400);
    let steep = 0, n = 0;
    for (let i = 3; i < STREET_WALLS.length; i += 3) {
      const [w0, s0, y0, w1, s1, y1] = STREET_WALLS.slice(i - 3, i + 3);
      if (w0 !== w1) continue;
      expect(s1).toBeGreaterThan(s0);
      if (s1 - s0 < 32) { n++; if (Math.abs(y1 - y0) / (s1 - s0) > 0.08) steep++; }
    }
    expect(steep / n).toBeLessThan(0.05); // přechody na dnešní zem severně a jižně od Palackého mostu
  });
});
