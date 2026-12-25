import { describe, expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile, encodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { LOD_EAVE_BIAS } from '../../src/world/iprEavesWindows';
import { fitIprRoof } from '../../src/world/iprRoof';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

// Pultová střecha 10 × 8 m: okap 10 m na jižní hraně z = 1, 12 m na z = 9.
// Severní průčelí má výplň po celé délce, obě boční jeden konec na okapu.
function shed() {
  const rec0 = { id: 1, h: 12, p: [1, 1, 11, 1, 11, 9, 1, 9] };
  const world = decodeTile(encodeTile({ tx: 0, tz: 0, buildings: [rec0], roads: [], rails: [], areas: [], pois: [], trees: [] }));
  const rec = world.buildings[0];
  const v = [[1, 10, 1], [11, 10, 1], [11, 12, 9], [1, 12, 9]];
  const faces = [[0, 2, 1], [0, 3, 2]].map(indices => ({ kind: 1, points: indices.map(k => v[k]) }));
  const [file] = encodeTiles([{ slot: 1, faces }]);
  const roofs = decodeIprTile(Uint8Array.from(file.bytes).buffer, 0, 0);
  const info = { rec, base: 0, top: 12, iprRoof: fitIprRoof(rec, roofs.get(1), 0) };
  return { rec, info, geo: buildLodGeometry([{ b: rec, base: 0, tx: 0, tz: 0 }], undefined, true, new Map([[1, info]])) };
}

function walls(g) {
  const out = [];
  for (let t = 0; t < g.index.length; t += 3) {
    const v = [0, 1, 2].map(k => g.index[t + k]);
    if (g.normal[3 * v[0] + 1] !== 0) continue;
    const P = v.map(i => [0, 1, 2].map(k => g.position[3 * i + k]));
    const e = v.map(i => g.extra[4 * i + 2]);
    expect(new Set(e).size).toBe(1);
    const u = [0, 1, 2].map(k => P[1][k] - P[0][k]), w = [0, 1, 2].map(k => P[2][k] - P[0][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    // Přední strana po zápisu do Float32 ve směru uložené normály.
    expect(n[0] * g.normal[3 * v[0]] + n[2] * g.normal[3 * v[0] + 2]).toBeGreaterThan(0);
    out.push({ P, z: e[0], area: Math.hypot(...n) / 2 });
  }
  return out;
}

describe('Přehled IPR: fasáda a výplň v jednom pásu', () => {
  it('pás nese kótu okapu, plocha stěn odpovídá obrysu a ubydou trojúhelníky', () => {
    const { info, geo } = shed();
    const eave = info.iprRoof.eave;
    expect(eave).toBeCloseTo(10, 6);
    const list = walls(geo);
    const code = Math.fround(LOD_EAVE_BIAS + Math.fround(eave));
    const band = list.filter(t => t.z > 1);
    expect(band.length).toBeGreaterThan(0);
    expect(band.every(t => t.z === code)).toBe(true);
    // Na okapu se pás nedělí: žádná slepá výplň nad celou hranou nezbyla.
    expect(list.some(t => t.z === 1)).toBe(false);
    // jih 10 × 13, sever 10 × 15, boky 8 × 13 + trojúhelník 8 × 2 / 2
    expect(list.reduce((s, t) => s + t.area, 0)).toBeCloseTo(130 + 150 + 2 * 112, 3);
    // Bez spojení: 4 × fasáda (8) + sever 2 + boky 2 × 1. Spojením 2 + 2 × 1 méně.
    expect(list.length).toBe(8);
  });

  it('nad okapem pásu shader okna zakáže, pod ním platí kód fasády', () => {
    const { info, geo } = shed();
    const eave = info.iprRoof.eave;
    const band = walls(geo).filter(t => t.z > 1);
    const decoded = band[0].z - LOD_EAVE_BIAS;
    expect(Math.abs(decoded - eave)).toBeLessThan(1e-5);
    // Pás severního průčelí sahá nad okap, kde dříve ležela slepá výplň.
    expect(band.some(t => t.P.some(p => p[1] > eave + 1))).toBe(true);
    expect(band.some(t => t.P.some(p => p[1] < 0))).toBe(true);
  });
});
