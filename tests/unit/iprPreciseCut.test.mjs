import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { cutProfile } from '../../src/data/iprPreciseCut.mjs';
import { decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { buildLodGeometry, buildTileQuadrants } from '../../src/world/buildingGeometry';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { beforeD87, beforeD100 } from '../lib/ipr-before-d87.mjs';

const read = f => readFileSync('public/data/' + f);
const terrain = decodeTerrain(read('terrain.bin'));
const height = (x, z) => sampleHeight(terrain, x, z);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Oba směry, zvenku čelní líc, zevnitř rub. Vzdálenější stěna
// nesmí schovat otvor v měřené výplni.
function probe(g, { a, b, nx, nz }, eave) {
  const triangles = [];
  for (let i = 0; i < g.index.length; i += 3) {
    const tri = Array.from(g.index.subarray(i, i + 3), j => new Vector3().fromArray(g.position, j * 3));
    if (tri.every(p => p.x < Math.min(a[0], b[0]) - .01) || tri.every(p => p.x > Math.max(a[0], b[0]) + .01)) continue;
    triangles.push(tri);
  }
  let hits = 0;
  const point = new Vector3(), normal = new Vector3(nx, 0, nz);
  for (let k = 1; k < 16; k++) {
    const p = new Vector3(...a).lerp(new Vector3(...b), k / 16);
    for (let row = 1; row <= 5; row++) {
      const centre = new Vector3(p.x, eave + (p.y - eave) * row / 6, p.z);
      for (const sign of [-1, 1]) {
        const ray = new Ray(centre.clone().addScaledVector(normal, .01 * sign), normal.clone().multiplyScalar(-sign));
        if (triangles.some(([u, v, w]) => ray.intersectTriangle(u, sign > 0 ? v : w, sign > 0 ? w : v, true, point)
            && point.distanceTo(centre) < .00002)) hits++;
      }
    }
  }
  return hits;
}

const cases = [
  { tz: -1, id: 27859068, slot: 201, start: 28220, segments: 6, length: .000907580,
    digest: 'a7ae80582c989fc70b1feed9e029437e211f14831b48a5bda1ccfc1c71d2c19c' },
  { tz: 0, id: 27859062, slot: 4344, start: 31015, segments: 7, length: .000060617,
    digest: '7976893079e00d3f9f44b9b7c7e9a0cca394d560f0e5f80cccd3b1912eafedaa' },
];

describe.each(cases)('IPRP v5, slot $slot', ({ tz, id, slot, start, segments, digest, length }) => {
  const file = 't_-1_' + tz + '.bin';
  const bytes = beforeD100(read('ipr-3d/' + file));
  const decode = b => decodeIprTile(Uint8Array.from(b).buffer, -1, tz);
  const tile = decode(bytes), faces = tile.get(slot);

  it('obnoví celý předchozí BIN a zachová jediného vlastníka řezu v XYZ', () => {
    expect(sha(bytes)).toBe(digest);
    const old = beforeD87(bytes);
    expect(decode(old)).toEqual(new Map([...tile].filter(([s]) => s !== slot)));
    const north = cutProfile(faces, true);
    expect(north).toHaveLength(segments);
    expect(north).toEqual(cutProfile(faces, false).reverse().map(([a, b]) => [b, a]));
    const other = read('ipr-3d/t_-1_' + (-1 - tz) + '.bin');
    expect(decodeIprTile(Uint8Array.from(other).buffer, -1, -1 - tz).has(slot)).toBe(false);
    expect(() => decode(other)).toThrow();
    const wrong = Buffer.from(old);
    wrong.writeUInt16LE(5, 4);
    expect(() => decode(wrong)).toThrow();
  });

  it('odmítne záměnu částí, verzí, chybějící řez, neplatné rozsahy a přetečení', () => {
    const vertex = start + 10, flags = vertex + bytes[start + 6] * 10, indices = flags + bytes[start + 7];
    const invalid = [
      b => b.writeInt32LE(-50000001, vertex), b => b.writeInt32LE(0, vertex + 4),
      b => b.writeInt16LE(-1, vertex + 8), b => b.copy(b, vertex + 10, vertex, vertex + 10),
      b => b.writeUInt32LE(0xffffffff, 12), b => b.writeUInt16LE(3, 4), b => b.writeUInt16LE(4, 4),
      ...[6, 8, 10, start, start + 2, start + 4, start + 6, start + 7, start + 8, start + 9,
        flags, indices, bytes.length - 1].map(at => b => { b[at] ^= 255; }),
      b => { b[flags] ^= 1; }, b => { b[flags] ^= 24; },
    ];
    if (tz === -1) invalid.push(b => b.writeInt32LE(2147483647, 23484), b => { b[23484 + 252 * 8] = 0; });
    for (const change of invalid) {
      const broken = Buffer.from(bytes);
      change(broken);
      expect(() => decode(broken)).toThrow();
    }
    for (const n of [start, vertex, flags, indices, bytes.length - 1]) expect(() => decode(bytes.subarray(0, n))).toThrow();
    expect(() => decode(Buffer.concat([bytes, bytes]))).toThrow();
    const crossing = faces.filter(f => f.points.some(p => p[2] > 0) && f.points.some(p => p[2] < 0));
    const ordered = crossing.slice().sort((a, b) => cutProfile([a], true)[0][0][0] - cutProfile([b], true)[0][0][0]);
    expect(() => cutProfile(ordered.filter((_, i) => i !== 1), true)).toThrow();
  });

  it('uzavře skutečnou krátkou hranu v obou LOD bez záměny líce a rubu', () => {
    const rec = decodeTile(read('world/' + file)).buildings.find(b => b.id === id);
    const ys = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2*i], rec.p[2*i+1]));
    const base = Math.min(...ys), top = Math.max(...ys) + rec.h;
    const roof = fitIprRoof(rec, faces, base);
    // Mimo povolenou dvojici musí zůstat dělení z D85.
    const old = fitIprRoof({ ...rec, id: 1 }, faces, base);
    for (const [lod, joins] of [roof.joins, roof.farJoins].entries()) {
      const index = joins.findIndex(({ a, b }) => Math.abs(Math.hypot(a[0]-b[0], a[2]-b[2]) - length) < 1e-9);
      expect(index).toBeGreaterThan(0);
      const build = iprRoof => {
        const info = { rec, base, top, streetHeight: height, iprRoof };
        return lod ? buildLodGeometry([{ b: rec, base, tx: -1, tz }], height, true, new Map([[id, info]]))
          : buildTileQuadrants([info], () => false, -250, tz * 500 + 250)[tz ? 3 : 1];
      };
      // D85 vynechala právě tento úsek kratší než 1 mm.
      expect(old[lod ? 'farJoins' : 'joins']).toEqual(joins.filter((_, i) => i !== index));
      const prior = build(old);
      expect(probe(prior, joins[index], roof.eave)).toBe(0);
      const current = build(roof);
      for (const j of [index - 1, index, index + 1]) expect(probe(current, joins[j], roof.eave)).toBe(150);
    }
  });
});

it('společný štít má čelní líc směrem k nižšímu domu i při výpadku jedné strany', () => {
  const pair = cases.map(({ id, slot, tz }) => {
    const file = 't_-1_' + tz + '.bin';
    const rec = decodeTile(read('world/' + file)).buildings.find(b => b.id === id);
    const ys = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2*i], rec.p[2*i+1]));
    const base = Math.min(...ys), top = Math.max(...ys) + rec.h;
    const faces = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -1, tz).get(slot);
    return [undefined, fitIprRoof(rec, faces, base)].map(iprRoof => {
      const info = { rec, base, top, streetHeight: height, iprRoof };
      const near = buildTileQuadrants([info], () => false, -250, tz * 500 + 250)[tz ? 3 : 1];
      const far = buildLodGeometry([{ b: rec, base, tx: -1, tz }], height, true, iprRoof && new Map([[id, info]]));
      return [near, far].map(lod0 => ({ rec, lod0 }));
    });
  });
  const point = new Vector3();
  for (const [a, b] of [[1, 1], [1, 0], [0, 1]]) for (const north of pair[0][a]) for (const south of pair[1][b]) {
    const houses = [north, south];
    const rows = partyWalls(houses);
    expect(rows).toHaveLength(1);
    const { exact, lod0, towardB } = rows[0];
    expect(exact).toBe(true);
    expect(lod0.length).toBeGreaterThan(0);
    // Samotný řez v (s,y) vynechá některé vějíře po zaokrouhlení
    // vrcholů na Float32. Měříme proto přímo v prostorové síti.
    for (const { from, to, higher, state } of lod0) {
      expect(state).not.toBe('neznámý');
      if (state === 'shoda') continue;
      const { position, index } = houses[higher].lod0;
      const n = new Vector3(towardB[0], 0, towardB[1]).multiplyScalar(higher ? -1 : 1);
      const [x, z] = from.xz.map((v, j) => (v + to.xz[j]) / 2);
      const [low, high] = from.y.map((y, j) => (y + to.y[j]) / 2);
      for (const t of [.1, .5, .9]) {
        const c = new Vector3(x, low + (high - low) * t, z);
        const ray = new Ray(c.clone().addScaledVector(n, .01), n.clone().negate());
        let hit = false;
        for (let i = 0; i < index.length && !hit; i += 3) {
          const v = k => new Vector3().fromArray(position, index[i + k] * 3);
          hit = !!ray.intersectTriangle(v(0), v(1), v(2), true, point) && point.distanceTo(c) < .00001;
        }
        expect(hit).toBe(true);
      }
    }
  }
});
