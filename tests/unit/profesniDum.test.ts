// Profesní dům vlevo od sv. Mikuláše na Malostranském náměstí: kóta hřebene, barvy a čtyři řady oken.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { buildingStyle, buildTileGeometry, markGableEdges } from '../../src/world/buildingGeometry';
import { FLOOR_H, packFacade } from '../../src/world/facade';
import { sampleHeight } from '../../src/world/heightfield';
import { fitKnownBuildings } from '../../src/world/knownBuildings';
import { highFoot } from '../../src/world/roofHeights';

const ID = 7645354;

describe('Profesní dům', () => {
  const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_-3_-1.bin')));
  fitKnownBuildings(tile.buildings);
  const rec = tile.buildings.find((b) => b.id === ID)!;
  const at = (x: number, z: number) => sampleHeight(terrain, x, z);

  it('má hřeben v kótě IPR, bílou omítku a tmavě červenou krytinu', () => {
    expect(highFoot(rec.p, at) + terrain.waterLevelAsl + rec.h).toBeCloseTo(230.8, 0);
    expect(buildingStyle(rec).facade).toBe('#e9e6de');
    expect(rec.rc).toBe('#8e3a2b');
  });

  it('nedostane arkýř, ten by na horní straně stál na zemi', () => {
    const info = { rec, base: 0, top: rec.h };
    markGableEdges([info], [{ p: new Float32Array([-1340, -130, -1340, -60]), w: 6 }]);
    expect((info as { orielEdge?: number }).orielEdge).toBeUndefined();
  });

  it('má vodorovné řady s patrem 5,5 m, pět na nižší straně', () => {
    const base = Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => at(rec.p[i * 2], rec.p[i * 2 + 1])));
    const top = highFoot(rec.p, at) + rec.h;
    const g = buildTileGeometry([{ rec, base, top, streetHeight: at }], () => false)!;
    const height = 5 * FLOOR_H, code = Math.fround(packFacade(height, 1));
    const offsets: number[] = [];
    let max = 0;
    for (let i = 0; i < g.extra.length / 4; i++) {
      if (g.extra[i * 4 + 3] !== code) continue;
      offsets.push(g.extra[i * 4 + 1] - g.position[i * 3 + 1] * FLOOR_H / 5.5);
      max = Math.max(max, g.extra[i * 4 + 1]);
    }
    expect(offsets.length).toBeGreaterThanOrEqual(rec.p.length / 2);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(0.001);
    expect(max).toBeCloseTo(height, 3);
  });

  it('na horní straně a za domkem nemá v parteru okna ani portály', () => {
    const base = Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => at(rec.p[i * 2], rec.p[i * 2 + 1])));
    const g = buildTileGeometry([{ rec, base, top: highFoot(rec.p, at) + rec.h, streetHeight: at }], () => false)!;
    const code = Math.fround(packFacade(5 * FLOOR_H, 1));
    let west = 0, behind = 0, open = 0;
    for (let q = 0; q < g.extra.length / 4; q++) {
      const [v, width] = [g.extra[q * 4 + 1], g.extra[q * 4 + 2]];
      // dvojice spodních vrcholů jednoho kusu parteru (pás pod PARTER_H začíná hluboko pod nulou)
      if (g.extra[q * 4 + 3] !== code || v >= 0 || g.extra[(q + 1) * 4 + 1] >= 0) continue;
      const x = (g.position[q * 3] + g.position[q * 3 + 3]) / 2, z = (g.position[q * 3 + 2] + g.position[q * 3 + 5]) / 2;
      if (x < -1320 && g.normal[q * 3] < -0.9) { west++; expect(width).toBe(0); }
      else if (x > -1264 && z > -82 && z < -73) { behind++; expect(width).toBe(0); }
      else if (width > 0) open++;
    }
    expect(west).toBeGreaterThan(0);
    expect(behind).toBeGreaterThan(0);
    expect(open).toBeGreaterThan(0);
  });
});
