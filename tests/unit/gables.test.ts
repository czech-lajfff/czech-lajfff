import { describe, it, expect } from 'vitest';
import { buildTileGeometry, markGableEdges, GABLE_CORE_R, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { hash01 } from '../../src/core/util';
import type { BuildingRec } from '../../src/data/types';

// Průčelní štíty měšťanských domů v historickém centru: hrana do ulice, ne boční stěna k sousedovi ani dvůr.

// id, která projdou výběrem podílu domů se štítem (hash), a jedno, které neprojde
const PASS = Array.from({ length: 200 }, (_, i) => i + 1).filter((id) => hash01(id * 3 + 11) <= 0.5);
const FAIL = Array.from({ length: 200 }, (_, i) => i + 1).find((id) => hash01(id * 3 + 11) > 0.5)!;

const house = (id: number, x0: number, z0: number, w: number, d: number, extra: Partial<BuildingRec> = {}): PlacedBuilding => ({
  rec: { id, p: new Float32Array([x0, z0, x0 + w, z0, x0 + w, z0 + d, x0, z0 + d]), h: 15, t: 'residential', ...extra } as unknown as BuildingRec,
  base: 0, top: 15,
});
// ulice podél osy x na z = −5 (šířka 6 m); domy 10 × 15 m řadově za ní, hrana 0 = jižní průčelí do ulice
const street = [{ p: new Float32Array([-100, -5, 200, -5]), w: 6 }];
const row = (ids: number[], x0 = 0) => ids.map((id, i) => house(id, x0 + i * 10, 0, 10, 15));

describe('průčelní štíty: výběr hrany do ulice', () => {
  it('řadové domy dostanou štít na průčelí do ulice, nikdy na boční stěně k sousedovi', () => {
    const list = row(PASS.slice(0, 3));
    markGableEdges(list, street);
    for (const b of list) expect(b.gableEdge).toBe(0);
  });

  it('dvorní stěna bez cesty v dosahu štít nedostane, ani když je dům bez ulice', () => {
    const list = [house(PASS[0], 0, 60, 10, 15)]; // 60 m od ulice
    markGableEdges(list, street);
    expect(list[0].gableEdge).toBeUndefined();
  });

  it('jen část domů (hash id), mimo historické centrum a u širokých průčelí nic', () => {
    const a = row([FAIL]);
    markGableEdges(a, street);
    expect(a[0].gableEdge).toBeUndefined();
    const far = [house(PASS[0], GABLE_CORE_R + 200, 0, 10, 15)];
    markGableEdges(far, [{ p: new Float32Array([GABLE_CORE_R, -5, GABLE_CORE_R + 400, -5]), w: 6 }]);
    expect(far[0].gableEdge).toBeUndefined();
    const wide = [house(PASS[0], 0, 0, 30, 30)]; // palác: průčelí 30 m
    markGableEdges(wide, street);
    expect(wide[0].gableEdge).toBeUndefined();
  });

  it('plochá střecha, kostel, část budovy nad zemí a nízký dům bez štítu', () => {
    const list = [
      house(PASS[0], 0, 0, 10, 15, { roof: 'flat' }),
      house(PASS[1], 10, 0, 10, 15, { t: 'church' }),
      house(PASS[2], 20, 0, 10, 15, { minH: 4 }),
      house(PASS[3], 30, 0, 10, 15, { h: 6 }),
    ];
    markGableEdges(list, street);
    for (const b of list) expect(b.gableEdge).toBeUndefined();
  });

  it('sedlová střecha z OSM štít dostane (hra ji kreslí jako valbu)', () => {
    const list = [house(PASS[0], 0, 0, 10, 15, { roof: 'gabled' })];
    markGableEdges(list, street);
    expect(list[0].gableEdge).toBe(0);
  });
});

describe('průčelní štíty: geometrie', () => {
  const tris = (b: PlacedBuilding) => buildTileGeometry([b], () => false)!;

  it('štít stojí v rovině průčelí nad okapem, je o něco vyšší než střecha a má přední stranu ven', () => {
    const plain = house(PASS[0], 0, 0, 10, 15);
    const withG = house(PASS[0], 0, 0, 10, 15);
    withG.gableEdge = 0;
    const g0 = tris(plain), g1 = tris(withG);
    const n0 = g0.index.length / 3, n1 = g1.index.length / 3;
    expect(n1).toBeGreaterThan(n0);
    // Před stěnami jsou vodorovné plochy střech, za čtyřmi stěnami štít.
    const first = (g1.capLevels?.[g1.capLevels.length - 1]?.end ?? 0) / 3 + 8;
    const P = g1.position, N = g1.normal, I = g1.index;
    let maxY = -Infinity, eave = Infinity;
    for (let t = first; t < first + (n1 - n0); t++) {
      const [a, b, c] = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
      for (const v of [a, b, c]) {
        // celý štít leží v pásu průčelí: od líce (z = 0) nejvýš 0,4 m dovnitř domu (dům je na z > 0)
        expect(P[v * 3 + 2]).toBeGreaterThanOrEqual(-1e-4);
        expect(P[v * 3 + 2]).toBeLessThanOrEqual(0.4 + 1e-4);
        expect(P[v * 3]).toBeGreaterThanOrEqual(-1e-4);
        expect(P[v * 3]).toBeLessThanOrEqual(10 + 1e-4);
        maxY = Math.max(maxY, P[v * 3 + 1]);
        eave = Math.min(eave, P[v * 3 + 1]);
      }
      // pořadí vrcholů odpovídá normále (přední strana ven)
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      expect(cx * N[a * 3] + cy * N[a * 3 + 1] + cz * N[a * 3 + 2]).toBeGreaterThanOrEqual(-1e-6);
    }
    expect(maxY).toBeGreaterThan(withG.top); // nad hřebenem
    expect(maxY).toBeLessThanOrEqual(withG.top + 0.61);
    expect(eave).toBeLessThan(withG.top - 2); // od okapu
  });
});
