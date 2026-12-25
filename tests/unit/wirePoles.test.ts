// Stožáry trolejí nad celými daty: pata trolejbusového ani tramvajového stožáru nestojí ve vozovce, na koleji ani v domě.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roadwaysAt } from '../../src/city/foreignRoadway';
import { Polyline } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { TransitData } from '../../src/data/types';
import { roadTrack } from '../../src/transit/laneShift';
import tramSupports from '../../src/transit/tramSupports.json';
import { TROLLEY, boomRanges, boomsUp } from '../../src/transit/trolleyWires';

const dir = 'public/data/world', tiles = readdirSync(dir).filter((n) => /^t_.*\.bin$/.test(n)).map((n) => decodeTile(readFileSync(`${dir}/${n}`)));
const at = roadwaysAt([tiles.flatMap((t) => t.roads)]);
const rails = new Map<string, number[]>();
for (const t of tiles) for (const r of t.rails) if (r.t === 'tram' && !r.tunnel) for (let i = 2; i < r.p.length; i += 2) {
  const [a, b, c, d] = r.p.slice(i - 2, i + 2);
  for (let x = Math.floor((Math.min(a, c) - 2) / 20); x <= (Math.max(a, c) + 2) / 20; x++) for (let z = Math.floor((Math.min(b, d) - 2) / 20); z <= (Math.max(b, d) + 2) / 20; z++) {
    const k = `${x},${z}`, l = rails.get(k);
    if (l) l.push(a, b, c, d); else rails.set(k, [a, b, c, d]);
  }
}
const railAt = (x: number, z: number) => {
  const l = rails.get(`${Math.floor(x / 20)},${Math.floor(z / 20)}`) ?? [];
  let best = Infinity;
  for (let i = 0; i < l.length; i += 4) {
    const dx = l[i + 2] - l[i], dz = l[i + 3] - l[i + 1], t = Math.max(0, Math.min(1, ((x - l[i]) * dx + (z - l[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - l[i] - dx * t, z - l[i + 1] - dz * t));
  }
  return best;
};

describe('stožáry trolejí', () => {
  it('trolejbusový stožár stojí mimo vozovky, přechody a koleje a výložník dosáhne nad trolej', () => {
    const { poles } = TROLLEY, bad: string[] = [];
    expect(poles.length / 4).toBeGreaterThan(500);
    for (let i = 0; i < poles.length; i += 4) {
      const [x, z, tx, tz] = poles.slice(i, i + 4), arm = Math.hypot(tx - x, tz - z);
      if (at(x, z, 0).length || railAt(x, z) < 1.7 || arm > 9.2) bad.push(`${x};${z}`);
    }
    expect(bad).toEqual([]);
  });

  it('tramvajový stožár nestojí ve vozovce ani na koleji', () => {
    const bad: string[] = [];
    let n = 0;
    for (const [key, m] of Object.entries(tramSupports as Record<string, number[]>)) {
      const [bx, bz] = key.split(',').map((v) => Number(v) * 500);
      for (let i = 0; i < m.length; i += 9) {
        const f = m[i + 8];
        if (f & 8) continue; // most: v půdorysu pod ním vede jiná ulice
        for (const [wall, k] of [[f & 1, 4], [f & 6, 6]]) {
          if (wall) continue;
          const x = bx + m[i + k] / 10, z = bz + m[i + k + 1] / 10;
          n++;
          if (at(x, z, 0.3).some((id) => id > 0) || railAt(x, z) < 1.25) bad.push(`${x.toFixed(1)};${z.toFixed(1)}`);
        }
      }
    }
    expect(n).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
  });

  it('linka 53 jede po Rašínově nábřeží na baterii a na Strahov pod trolejí', () => {
    const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
    const near = TROLLEY.wires.some((p) => p.some((x, i) => i % 2 === 0 && x > -700 && x < -400 && p[i + 1] > 900 && p[i + 1] < 1700));
    expect(near).toBe(false);
    const r53 = transit.routes.find((r) => r.short === '53')!;
    for (const v of r53.variants) {
      const track = new Polyline(roadTrack(r53, v)), stops = v.stops.map((s) => track.project(s.x, s.z).s), up = boomRanges(track, stops);
      const share = up.reduce((n, q, i) => n + (i % 2 ? q : -q), 0) / track.length;
      expect(up.length, v.headsign).toBe(2);
      expect(share).toBeGreaterThan(0.4);
      const quay = track.project(-524, 1384);
      if (Math.hypot(track.sample(quay.s)[0] + 524, track.sample(quay.s)[1] - 1384) < 10) expect(boomsUp(up, quay.s)).toBe(false);
    }
  });
});
