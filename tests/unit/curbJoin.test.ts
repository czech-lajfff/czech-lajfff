import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { KOMUNARDU_CURB_WAY } from '../../src/roads/curbJoin';
import { KIND, type RoadGeo } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';

let main: RoadGeo[], fixed: RoadGeo[];
beforeAll(() => {
  const tile = decodeTile(readFileSync('public/data/world/t_4_-3.bin'));
  const dem = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const index = RoadIndex.decode(new Uint8Array(readFileSync('public/data/roads.bin')).buffer);
  fixed = index.build(tile, dem).filter((g): g is RoadGeo => !!g);
  // Stejná osa a šířka jako před překrytím. ID sousední větve zachová třídu i asfaltový povrch.
  main = index.build({ ...tile, roads: tile.roads.map(r => r.id === KOMUNARDU_CURB_WAY ? { ...r, id: 1187434913 } : r) }, dem)
    .filter((g): g is RoadGeo => !!g);
});

const triangles = (geos: RoadGeo[], kind: number) => geos.flatMap(g => {
  const out: number[][] = [];
  for (let i = 0; i < g.index.length; i += 3) {
    if (g.road[g.index[i] * 4 + 3] >> 8 !== kind) continue;
    out.push(Array.from(g.index.slice(i, i + 3)).flatMap(v => Array.from(g.position.slice(v * 3, v * 3 + 3))));
  }
  return out;
});

const highestAt = (geos: RoadGeo[], kind: number, x: number, z: number) => Math.max(-Infinity,
  ...triangles(geos, kind).flatMap(([ax, ay, az, bx, by, bz, cx, cy, cz]) => {
    const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(det) < 1e-8) return [];
    const b = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / det;
    const c = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / det;
    return b >= 0 && c >= 0 && b + c <= 1 ? [ay + b * (by - ay) + c * (cy - ay)] : [];
  }));

describe('okraj asfaltu u jižního vjezdu do Komunardů', () => {
  it('klín pěšího pásu ve spoji přibližně pod 43° do vozovky nesahá', () => {
    const x = 2065.71, z = -1270.29;
    for (const geos of [main, fixed]) {
      expect(highestAt(geos, KIND.carriage, x, z)).toBeGreaterThan(-Infinity);
      expect(highestAt(geos, KIND.footway, x, z)).toBe(-Infinity);
    }
    expect(triangles(fixed, KIND.footway)).toEqual(triangles(main, KIND.footway));
  });

  it('ponechá kolejové pásy i sousední asfalt v původní výšce', () => {
    const track = triangles(main, KIND.tram);
    expect(track.length).toBeGreaterThan(0);
    // pás koleje leží na hotové vozovce, jejíž sklon se ve srovnávací cestě liší o desetiny milimetru
    const same = triangles(fixed, KIND.tram), flat = (list: number[][]) => list.map((t) => t.filter((_, i) => i % 3 !== 1));
    expect(flat(same)).toEqual(flat(track));
    expect(Math.max(...same.flatMap((t, k) => t.map((v, i) => Math.abs(v - track[k][i]))))).toBeLessThan(0.002);
    const x = 2061.7, z = -1274.6;
    // náhradní ID srovnávací cesty nemá navázaný konec (joins), sklon vozovky i koleje, která na ní leží, se proto liší do 0,5 mm
    const lifted = triangles(fixed, KIND.tram);
    expect(lifted.length).toBe(track.length);
    expect(Math.max(...lifted.flatMap((t, i) => t.map((v, k) => Math.abs(v - track[i][k]))))).toBeLessThan(0.001);
    expect(highestAt(fixed, KIND.carriage, x, z)).toBeCloseTo(highestAt(main, KIND.carriage, x, z), 2);
  });
});

describe('styk cest 128352010 a 128352002 na Václavském náměstí', () => {
  it('nemá v dlažbě mezeru ani dvojí vrstvu', () => {
    const tile = decodeTile(readFileSync('public/data/world/t_0_1.bin'));
    const dem = decodeTerrain(readFileSync('public/data/terrain.bin'));
    const index = RoadIndex.decode(new Uint8Array(readFileSync('public/data/roads.bin')).buffer);
    const roads = tile.roads.filter((r) => r.id === 128352010 || r.id === 128352002);
    const geos = index.build({ ...tile, roads, rails: [] }, dem).filter((g): g is RoadGeo => !!g);
    const layers = (x: number, z: number) => triangles(geos, KIND.carriage).filter(([ax, , az, bx, , bz, cx, , cz]) => {
      const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      const b = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / det, c = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / det;
      return b > 0 && c > 0 && b + c < 1;
    }).length;
    // vnější i vnitřní kraj ohybu, 3 m od osy a 25 cm před a za stykem
    const x = 356.4, z = 604.4, nx = -0.873, nz = 0.488;
    for (const u of [-3, 3]) for (const v of [-0.25, 0.25]) expect(layers(x + nx * u - nz * -v, z + nz * u + nx * -v)).toBe(1);
  });
});

describe('protilehlá ramena Široké v křižovatce s Pařížskou', () => {
  it('nemají mezi sebou klín, kterým by prosvítal asfalt Pařížské', () => {
    const tile = decodeTile(readFileSync('public/data/world/t_-1_-1.bin'));
    const index = RoadIndex.decode(new Uint8Array(readFileSync('public/data/roads.bin')).buffer);
    const geos = index.build(tile, decodeTerrain(readFileSync('public/data/terrain.bin'))).filter((g): g is RoadGeo => !!g);
    const top = (x: number, z: number): number => {
      let best = -Infinity, code = 0;
      for (const { index: idx, position: p, road } of geos) for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
        if (Math.abs(p[a] - x) > 40 || Math.abs(p[a + 2] - z) > 40) continue;
        const det = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a]);
        if (Math.abs(det) < 1e-8) continue;
        const u = ((x - p[a]) * (p[c + 2] - p[a + 2]) - (z - p[a + 2]) * (p[c] - p[a])) / det, v = ((p[b] - p[a]) * (z - p[a + 2]) - (p[b + 2] - p[a + 2]) * (x - p[a])) / det;
        const y = p[a + 1] + u * (p[b + 1] - p[a + 1]) + v * (p[c + 1] - p[a + 1]);
        if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001 && y > best) { best = y; code = road[idx[i] * 4 + 3]; }
      }
      return code;
    };
    // uzel −138,7; −216,7, napříč ulicí 1 až 2,8 m od osy na obě strany, podél ní ±6 cm
    let asphalt = 0;
    for (const side of [1, -1]) for (let s = 1; s <= 2.8; s += 0.3) for (const q of [-0.06, -0.03, 0.03, 0.06]) {
      if (!(top(-138.7 + 0.31 * s * side - 0.95 * q, -216.7 + 0.95 * s * side + 0.31 * q) & 128)) asphalt++;
    }
    expect(asphalt).toBe(0);
  });
});
