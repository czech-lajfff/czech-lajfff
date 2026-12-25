import { describe, it, expect } from 'vitest';
import { buildTileGeometry, insetValid, type PlacedBuilding } from '../../src/world/buildingGeometry';
import type { BuildingRec } from '../../src/data/types';
import { pointInRing } from '../../src/core/util';

// Valbová střecha z posunutého obrysu: u členitého obrysu (úzký výběžek, zářez) se posunutý obrys protne a střecha
// trčela nad dům jako křídlo (U Zlatého jednorožce na Staroměstském náměstí). insetValid takový obrys odmítne.

const ring = (pts: number[]) => pts;

describe('posunutý obrys střechy', () => {
  it('obdélník posunutý o 2 m je platný', () => {
    const p = ring([0, 0, 20, 0, 20, 10, 0, 10]);
    expect(insetValid([p], [[2, 2, 18, 2, 18, 8, 2, 8]])).toBe(true);
  });

  it('otočená hrana (zkolabovaný výběžek) je neplatná', () => {
    const p = ring([0, 0, 20, 0, 20, 10, 0, 10]);
    // horní hrana posunutá „přes“ dolní: směr hrany 2→3 se obrátil
    expect(insetValid([p], [[2, 2, 18, 2, 2, 8, 18, 8]])).toBe(false);
  });

  it('posunutý obrys dvora, který kříží vnější, je neplatný', () => {
    const outer = ring([0, 0, 20, 0, 20, 20, 0, 20]);
    const hole = ring([5, 5, 5, 15, 15, 15, 15, 5]);
    // dvůr posunutý ven přes vnější posunutý obrys: hrany se kříží, nebo ho celý obepíná
    expect(insetValid([outer, hole], [[4, 4, 16, 4, 16, 16, 4, 16], [3, 6, 3, 14, 17, 14, 17, 6]])).toBe(false);
    expect(insetValid([outer, hole], [[4, 4, 16, 4, 16, 16, 4, 16], [2, 2, 2, 18, 18, 18, 18, 2]])).toBe(false);
    expect(insetValid([outer, hole], [[2, 2, 18, 2, 18, 18, 2, 18], [4, 4, 4, 16, 16, 16, 16, 4]])).toBe(true);
  });

  it('U Zlatého jednorožce (OSM 128154, 35 bodů a dvůr): střecha nepřesáhne vrchol domu', () => {
    const p = [5.7, 54.3, 13.3, 48.3, 13, 47.7, 13.4, 47.5, 19, 54.5, 33.9, 68.9, 35.3, 69.8, 34.6, 70.8, 33, 69.8, 30.5, 72.3, 37.2, 77, 39.5, 74.3, 37.1, 72.7, 37.9, 71.6, 41.9, 74.5, 47.3, 68.2, 47.5, 68.3, 48.9, 66.3, 72.5, 87.7, 73.4, 87.8, 75.8, 88.8, 72.2, 94.1, 72.9, 94.6, 61.1, 110.4, 49.8, 100.9, 30.5, 83.4, 14.2, 66.5, 11.4, 62.9, 10.6, 63.5, 9.8, 62.7, 10.2, 62.2, 5.4, 56.3, 4.8, 56.8, 3.3, 55.1, 5, 53.8];
    const hole = [59.7, 93, 59.9, 92.8, 63.4, 95.2, 67.8, 88.9, 52.6, 77.1, 47.5, 84.2, 54.7, 89.4, 55.4, 88.5, 57.7, 90.1, 56.9, 91];
    const b: PlacedBuilding = { rec: { id: 128154, p: new Float32Array(p), holes: [new Float32Array(hole)], h: 14.2, t: 'residential' } as unknown as BuildingRec, base: 0, top: 14.2 };
    const g = buildTileGeometry([b], () => false)!;
    // vrcholy hřebene (nejvyšší úroveň střechy) leží v půdorysu domu, ne ve dvoře ani venku
    let maxY = -Infinity;
    for (let i = 0; i < g.position.length / 3; i++) maxY = Math.max(maxY, g.position[i * 3 + 1]);
    expect(maxY).toBeLessThanOrEqual(14.2 + 1e-3);
    for (let i = 0; i < g.position.length / 3; i++) {
      if (Math.abs(g.position[i * 3 + 1] - maxY) > 1e-3) continue;
      const x = g.position[i * 3], z = g.position[i * 3 + 2];
      // vrchol obrysu (plochá střecha nebo okap ve výšce hřebene) leží na hranici, ne mimo
      const onOutline = [p, hole].some((r) => { for (let k = 0; k < r.length; k += 2) if (Math.hypot(r[k] - x, r[k + 1] - z) < 0.01) return true; return false; });
      if (onOutline) continue;
      expect(pointInRing(x, z, p) && !pointInRing(x, z, hole), `vrchol hřebene [${x.toFixed(1)}, ${z.toFixed(1)}]`).toBe(true);
    }
  });
});
