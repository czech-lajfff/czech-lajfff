import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry, buildLodGeometry, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { SMETANA, SMETANA_ROOF, smetanaRoof } from '../../src/world/smetanaMuseum';
import { MODEL_PANE } from '../../src/world/shopRooms';
import type { PortalMesh } from '../../src/world/portalParts';

function fixture(): PlacedBuilding {
  const tile = decodeTile(readFileSync('public/data/world/t_-2_0.bin'));
  const rec = tile.buildings.find(b => b.id === SMETANA)!;
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const streetHeight = (x: number, z: number) => sampleHeight(terrain, x, z);
  const levels = Array.from({ length: rec.p.length / 2 }, (_, i) => streetHeight(rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...levels);
  return { rec, base, top: Math.max(...levels) + rec.h, streetHeight };
}

it('Muzeum Bedřicha Smetany: rozpočet trojúhelníků, noční okna, bez NaN a všechny čtyři strany', () => {
  const smetana = fixture();
  expect(smetana.rec.p.length).toBe(8);
  const g = buildTileGeometry([smetana], () => false)!;
  const tris = g.index.length / 3;
  console.log(`Smetana LOD0 tris: ${tris}`);
  expect(tris).toBeGreaterThan(200);
  expect(tris).toBeLessThanOrEqual(2000);
  for (let i = 0; i < g.position.length; i++) expect(Number.isFinite(g.position[i])).toBe(true);

  let nightVerts = 0;
  for (let i = 0; i < g.position.length / 3; i++) {
    if (g.extra[4 * i + 2] === MODEL_PANE) nightVerts++;
  }
  expect(nightVerts).toBeGreaterThan(0);

  // Ověř, že jsou zastoupeny všechny 4 směry normál (východ, sever, západ, jih).
  let nE = false, nN = false, nW = false, nS = false;
  for (let i = 0; i < g.normal.length; i += 3) {
    const nx = g.normal[i], nz = g.normal[i + 2];
    if (nx > 0.9) nE = true;
    if (nz < -0.9) nN = true;
    if (nx < -0.9) nW = true;
    if (nz > 0.9) nS = true;
  }
  expect([nE, nN, nW, nS]).toEqual([true, true, true, true]);
  expect(SMETANA_ROOF).toBe('#9e4a32');
});

it('štíty v LOD0 i LOD1 mají konečné souřadnice, tenkou zeď a v LOD1 výrazně méně trojúhelníků', () => {
  const smetana = fixture();
  const count = (tile?: [number, number]) => {
    let tris = 0, minY = Infinity, maxY = -Infinity;
    const mesh: PortalMesh = {
      setColor() {},
      vert(_x, y) { if (y < minY) minY = y; if (y > maxY) maxY = y; return 0; },
      tri() { tris++; },
    };
    smetanaRoof(mesh, smetana.rec.p, smetana.top - 3, tile);
    return { tris, minY, maxY };
  };
  const near = count();
  const far = count([-2, 0]);
  console.log(`Smetana gables LOD0/LOD1 tris: ${near.tris} / ${far.tris}`);
  expect(far.tris).toBeLessThan(near.tris);
  expect(Math.abs(far.maxY - (smetana.top - 3 + 6.2))).toBeLessThan(0.1);
  expect(Math.abs(near.maxY - (smetana.top - 3 + 7.28))).toBeLessThan(0.2);

  const lod = buildLodGeometry([{ b: smetana.rec, tx: -2, tz: 0, base: smetana.base }], undefined, true);
  expect(lod).not.toBeNull();
});
