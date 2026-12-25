import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { CUT_END, CUT_HALF, CUT_STATION_HALF, FunicularCut, UJEZD_EXIT } from '../../src/transit/funicularCut';
import { funicularPose } from '../../src/transit/funicularPlatforms';
import { funicularRoof } from '../../src/transit/models';

const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')), g = (x: number, z: number) => sampleHeight(terrain, x, z);
const up = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.find((r: { mode: string }) => r.mode === 'funicular').variants
  .find((v: { stops: { name: string }[] }) => v.stops[0].name === 'Újezd');
const track = new Polyline(up.shape), cut = new FunicularCut(track, 1.75, g);
const at = (s: number, u: number): [number, number] => { const [x, z, h] = cut.sample(s); return [x + Math.cos(h) * u, z - Math.sin(h) * u]; };

describe('zářez lanovky u Újezdu', () => {
  it('vůz projede pod lávkou se spodkem desky ve výšce 19 m', () => {
    const bridge = track.project(-1294.4, 538.9).s;
    let top = -Infinity;
    for (let s = bridge - 8; s <= bridge + 8; s += 0.5) {
      const [x, z, h] = track.sample(s), p = funicularPose((px, pz) => cut.rail(cut.at(px, pz).s), x, z, h + Math.PI);
      for (let d = -6; d <= 6; d += 0.25) {
        const along = s - d * Math.cos(p.tilt), y = p.y + (funicularRoof(d) + 0.08) * Math.cos(p.tilt) - d * Math.sin(p.tilt);
        if (Math.abs(along - bridge) < 1.75) top = Math.max(top, y);
      }
    }
    // výška domluvená s lávkou v Bridges.ts: aspoň 30 cm nad střechou vozu
    expect(19 - top).toBeGreaterThan(0.3);
  });

  it('kolej vyjde plynule na terén a dno nikde není nad ním', () => {
    expect(Math.abs(cut.rail(80) - g(...at(80, 0)))).toBeLessThan(0.01);
    for (let s = -4; s <= CUT_END; s++) expect(cut.rail(s)).toBeLessThan(g(...at(s, 0)) + 0.02);
    for (let s = CUT_END; s <= 80; s++) expect(Math.abs(cut.rail(s) - g(...at(s, 0)))).toBeLessThan(0.15);
  });

  it('schody východu na sebe navazují a končí ve výšce náměstíčka', () => {
    const steps = cut.stairs, E = UJEZD_EXIT;
    expect(steps[0].u[1]).toBe(E.foot); expect(steps[0].y - cut.landing).toBeLessThan(0.175);
    steps.forEach((q, i) => {
      if (!i) return;
      const p = steps[i - 1];
      expect(q.y - p.y).toBeGreaterThan(0.1); expect(q.y - p.y).toBeLessThan(0.175);
      if (q.along === 'u') expect(q.u[1]).toBeCloseTo(p.u[0], 6); else expect(q.d[0]).toBeCloseTo(p.d[1], 6);
    });
    expect(steps.at(-1)!.d[1]).toBe(E.out); expect(steps.at(-1)!.d[1] - steps.at(-1)!.d[0]).toBeGreaterThan(1.8);
    expect(Math.abs(steps.at(-1)!.y - g(...cut.point((E.far + E.near) / 2, E.out + 0.3)))).toBeLessThan(0.02);
    for (const q of steps) expect(cut.height(...cut.point((q.u[0] + q.u[1]) / 2, (q.d[0] + q.d[1]) / 2))).toBeCloseTo(q.y, 6);
  });

  it('dno platí jen uvnitř obrysu a za jeho okrajem nic', () => {
    const top = cut.sections.find((q) => q.half === CUT_STATION_HALF)!.s, last = cut.sections.at(-1)!.s;
    for (let s = last + 0.05; s < CUT_END; s += 0.7) {
      const half = s <= top ? CUT_STATION_HALF : CUT_HALF;
      for (const side of [-1, 1]) {
        expect(cut.height(...at(s, side * (half - 0.05)))).toBeCloseTo(cut.floor(s), 3);
        // vpravo dolů navazuje na halu první rameno východu
        if (side > 0 && 1.75 - s > UJEZD_EXIT.d0 - 0.2 && 1.75 - s < UJEZD_EXIT.d1 + 0.2) continue;
        expect(cut.height(...at(s, side * (half + 0.05)))).toBeUndefined();
      }
    }
    expect(cut.height(...at(CUT_END + 0.2, 0))).toBeUndefined(); expect(cut.height(...at(last - 0.2, 0))).toBeUndefined();
    expect(cut.height(0, 0)).toBeUndefined();
  });
});
