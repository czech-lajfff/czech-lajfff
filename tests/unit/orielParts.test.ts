import { readFileSync } from 'node:fs';
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { BuildingRec } from '../../src/data/types';
import { buildTileGeometry, buildingStyle, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { isChurchBuilding } from '../../src/world/landmarkRules';
import { markHouseParts, octagon } from '../../src/world/orielParts';

const HOUSE = 27859034, ORIEL = 479303847, COLUMN = 479303852, PIERS = [479303837, 479303855];
const bytes = readFileSync('public/data/world/t_-1_0.bin');
const list = decodeTile(new Uint8Array(bytes).buffer).buildings as BuildingRec[];
const place = (): PlacedBuilding[] => {
  const placed = list.map((rec) => ({ rec, base: 6, top: 6 + rec.h }));
  markHouseParts(placed, isChurchBuilding);
  return placed;
};
const only = (placed: PlacedBuilding[], id: number) => buildTileGeometry(placed.filter((b) => b.rec.id === id), () => false)!;

describe('arkýře a drobné díly domů', () => {
  it('arkýř a sloupek U Zlatého rohu patří k domu, pilířky na Malém náměstí mají jeho omítku', () => {
    const by = new Map(place().map((b) => [b.rec.id, b]));
    expect(by.get(ORIEL)).toMatchObject({ oriel: true, host: { rec: { id: HOUSE } } });
    expect(by.get(COLUMN)!.host!.rec.id).toBe(HOUSE);
    // pilíře portiku stojí před oběma obrysy Richtrova domu a končí pod okny prvního patra
    expect(PIERS.map((id) => by.get(id)!.host!.rec.id)).toEqual([445462651, 2437983]);
    for (const id of PIERS) expect(by.get(id)!.top).toBeCloseTo(9.4);
    for (const b of by.values()) if (b.host) expect(isChurchBuilding(b.host.rec)).toBe(false);
  });
  it('arkýř má barvu domu, okna v jeho řadách, krakorec pod sebou a cibuli nad okapem', () => {
    const placed = place(), g = only(placed, ORIEL), col = g.color, plaster = new Color(buildingStyle(placed.find((b) => b.rec.id === HOUSE)!.rec).facade);
    const part = placed.find((b) => b.oriel && b.rec.id === ORIEL)!;
    expect([col[0], col[1], col[2]]).toEqual([plaster.r, plaster.g, plaster.b].map((v) => Math.round(v * 255)));
    let windows = 0, low = Infinity, high = -Infinity;
    for (let i = 0; i < g.position.length / 3; i++) {
      if (g.extra[i * 4 + 2] >= 2.4 && g.extra[i * 4 + 3] > 0) windows++;
      low = Math.min(low, g.position[i * 3 + 1]); high = Math.max(high, g.position[i * 3 + 1]);
    }
    expect(windows / 4).toBeGreaterThanOrEqual(5);
    expect(low).toBeGreaterThan(part.base + 2.2);
    expect(high).toBeGreaterThan(part.host!.top - 3);
    expect(g.index.length / 3).toBeLessThan(700);
  });
  it('stěny míří ven a pořadí vrcholů souhlasí s normálou', () => {
    const placed = place(), g = only(placed, ORIEL), P = g.position, N = g.normal;
    const ring = octagon(list.find((b) => b.id === ORIEL)!.p, list.find((b) => b.id === HOUSE)!.p);
    const cx = ring.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b) / 8, cz = ring.filter((_, i) => i % 2).reduce((a, b) => a + b) / 8;
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [g.index[i], g.index[i + 1], g.index[i + 2]].map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]);
      const k = g.index[i], u = b.map((v, q) => v - a[q]), w = c.map((v, q) => v - a[q]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      expect(n[0] * N[k * 3] + n[1] * N[k * 3 + 1] + n[2] * N[k * 3 + 2]).toBeGreaterThan(-1e-6);
      if (Math.abs(N[k * 3 + 1]) < 0.2) expect(N[k * 3] * (a[0] - cx) + N[k * 3 + 2] * (a[2] - cz)).toBeGreaterThan(0);
    }
  });
});
