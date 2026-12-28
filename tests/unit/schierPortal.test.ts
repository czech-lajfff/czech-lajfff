import { NIGHT_MODEL_PANE } from '../../src/world/shopRooms';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry, buildTileQuadrants } from '../../src/world/buildingGeometry';
import { NearFacadeIndex } from '../../src/world/nearFacadeIndex';
import { PORTAL_SIDE } from '../../src/world/passageShape';
import { SCHIER_PORTAL } from '../../src/world/schierPortal';

const rec = decodeTile(new Uint8Array(readFileSync('public/data/world/t_-1_-1.bin')).buffer).buildings.find((b) => b.id === SCHIER_PORTAL)!;
const g = buildTileGeometry([{ rec, base: 6, top: 6 + rec.h }], () => false)!;

it('portál Schierova domu má model místo hladkého hranolu a drží se svého obrysu', () => {
  const xs = [...rec.p].filter((_, i) => i % 2 === 0), zs = [...rec.p].filter((_, i) => i % 2);
  expect(g.index.length / 3).toBeGreaterThan(1000);
  expect(g.index.length / 3).toBeLessThan(4400);
  for (let i = 0; i < g.position.length; i += 3) {
    expect(g.position[i]).toBeGreaterThan(Math.min(...xs) - 0.6);
    expect(g.position[i]).toBeLessThan(Math.max(...xs) + 0.6);
    expect(g.position[i + 2]).toBeGreaterThan(Math.min(...zs) - 0.6);
    expect(g.position[i + 2]).toBeLessThan(Math.max(...zs) + 0.6);
  }
});

it('líce trojúhelníků souhlasí s normálami a nikde nejsou okna obytného domu', () => {
  const P = g.position, N = g.normal;
  for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k] * 3), u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    expect(n[0] * N[a] + n[1] * N[a + 1] + n[2] * N[a + 2]).toBeGreaterThan(-1e-5);
  }
  // Sklo balkonových dveří má vlastní kód, kov nulu a kámen natočení k boku.
  for (let i = 2; i < g.extra.length; i += 4) { if (g.extra[i] === NIGHT_MODEL_PANE) continue; expect(g.extra[i]).toBeGreaterThanOrEqual(0); expect(g.extra[i]).toBeLessThanOrEqual(g.extra[i + 1] ? PORTAL_SIDE + 1e-6 : 0); }
});

it('kroužky mříže se kreslí jednou: v Ultra jemnější, jinde jednodušší', () => {
  const q = buildTileQuadrants([{ rec, base: 6, top: 6 + rec.h }], () => false, -250, -250).find((c) => c)!;
  const near = q.near!, common = near.find((r) => r.ultra === undefined)!, idx = new NearFacadeIndex(near, q.index);
  const [plain, fine] = [false, true].map((u) => near.find((r) => r.ultra === u)!.count);
  expect(fine).toBeGreaterThan(plain);
  idx.select(common, 60, q.index.slice(), false);
  expect(idx.count).toBe(common.count + plain);
  idx.select(common, 60, q.index.slice(), true);
  expect(idx.count).toBe(common.count + fine);
});
