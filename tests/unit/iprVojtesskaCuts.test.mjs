import { Ray, Vector3 } from 'three';
import { buildTileGeometry, buildLodGeometry } from '../../src/world/buildingGeometry';
import { AssertionError } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { flipVojtesska, verifyVojtesskaSlot, vojtesskaCuts } from '../../tools/ipr-3d/vojtesska-cuts.mjs';

const read = file => readFileSync('public/data/' + file);
const file = 't_-1_2.bin', slot = 2853, id = 31926749;
const world = unpackWorldSync(read('world/' + file));
const hash = createHash('sha256').update(world).digest('hex');
const after = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -1, 2).get(slot);

// Zpět pouze úhlopříčky dekódovaného severu, žádné náhradní kóty.
// Jedna ze čtyř výměn zanikla při zaokrouhlení dvou bodů na hranici.
const before = after.slice();
for (const [i, j, k, l] of [[70, 74, 0, 1], [75, 73, 0, 2], [76, 77, 2, 0]]) {
  const [a, d, c] = after[i].points, b = after[j].points[2];
  const rotate = (t, n) => t.map((_, m) => t[(m + 3 - n) % 3]);
  before[i] = { kind: 1, points: rotate([a, b, c], k) };
  before[j] = { kind: 1, points: rotate([b, a, d], l) };
}

it('Vojtěšská: stejné vrcholy a řez na obou stranách, shodné otisky celých IPRB', () => {
  verifyVojtesskaSlot(before, after);
  const object = { slot, id: 95144, faces: before, sheet: '57-1', invalid: [] };
  const rows = [{ slot, status: 'accepted', osmIds: [id], candidates: [{ id: object.id }] }];
  expect(() => vojtesskaCuts(file, rows, [object], hash)).toThrow(AssertionError);
  expect(() => verifyVojtesskaSlot(after, after)).toThrow(/IPRB slotu 2853/);
  expect(() => verifyVojtesskaSlot(before, before)).toThrow(/IPRB slotu 2853/);
});

it('nepřipustí výměnu přes výškový zlom ani jinou společnou hranu', () => {
  const face = (...points) => ({ kind: 1, points });
  const a = [0, 1, 0], b = [2, 1, 2], c = [0, 1, 2], d = [2, 1, 0];
  const other = face(b, a, d);
  const faces = [face(a, b, c), other];
  expect(flipVojtesska(faces, 0, 1, 0)).toBe(0);
  expect(faces).toEqual([face(a, d, c), face(c, d, b)]);
  expect(() => flipVojtesska([face(a, b, [0, 1.01, 2]), other], 0, 1, 0)).toThrow(/Zlom/);
  expect(() => flipVojtesska([face(a, b, c), other], 0, 1, 1)).toThrow();
});

it('OSM 31926749: po osazení v obou LOD bez překryvu se stejným okapem, maximem a detaily', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const rec = decodeTile(world).buildings.find(b => b.id === id);
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], rec.p[2 * i + 1]]);
  const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), fixed = fitIprRoof(rec, after, base);
  const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
  expect(coverage(skin(before)).overlap).toBeCloseTo(.11, 8);
  expect(coverage(skin(after)).overlap).toBeLessThan(1e-8);
  expect(fixed.eave).toBe(old.eave);
  expect(fixed.details).toEqual(old.details);
  const peak = triangles => Math.max(...triangles.flat().map(p => p[1]));
  for (const lod of ['near', 'far']) {
    expect(fixed[lod].flat().some(p => p[2] < 1000)).toBe(true);
    expect(fixed[lod].flat().some(p => p[2] > 1000)).toBe(true);
    expect(peak(fixed[lod])).toBe(peak(old[lod]));
    expect(coverage(old[lod]).overlap).toBeGreaterThan(.1);
    const { gap, outside, overlap } = coverage(fixed[lod], [[[...ring, ring[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});

it('D97: čp. 240 má jediného vlastníka a souvislý řez i při změně LOD (#659)', () => {
  const registry = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
  expect(Object.keys(registry).filter(f => registry[f].some(b => b.id === 28787686))).toEqual([file]);
  const rec = decodeTile(world).buildings.find(b => b.id === 28787686);
  const terrain = decodeTerrain(read('terrain.bin'));
  const base = Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) =>
    sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1])));
  const faces = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -1, 2).get(2854);
  const info = { rec, base, top: base + rec.h, iprRoof: fitIprRoof(rec, faces, base) };
  // Oba díly kreslí stejný vlastník, i bez severního doplňku.
  const meshes = [
    buildTileGeometry([info], () => false),
    buildLodGeometry([{ b: rec, base, tx: -1, tz: 2 }], undefined, true, new Map([[rec.id, info]])),
  ];
  const profiles = meshes.map(mesh => {
    const profile = [];
    const vertex = i => new Vector3().fromArray(mesh.position, mesh.index[i] * 3);
    const triangles = Array.from({ length: mesh.index.length / 3 }, (_, i) =>
      [vertex(i * 3), vertex(i * 3 + 1), vertex(i * 3 + 2)]);
    for (let i = 0; i < 65; i++) {
      const x = -478 + .25 * i;
      const heights = [-.001, .001].map(dz => {
        const ray = new Ray(new Vector3(x, 100, 1000 + dz), new Vector3(0, -1, 0));
        let highest = -Infinity;
        for (const [a, b, c] of triangles) {
          const hit = ray.intersectTriangle(a, b, c, true, new Vector3());
          if (!hit) continue;
          // Promítnout zpět po vlastní rovině, ať neměříme sklon střechy.
          const n = b.clone().sub(a).cross(c.clone().sub(a));
          highest = Math.max(highest, hit.y + dz * n.z / n.y);
        }
        expect(highest).toBeGreaterThan(info.iprRoof.eave);
        return highest;
      });
      profile.push(heights);
    }
    return profile;
  });
  for (const north of profiles) for (const south of profiles) {
    for (let i = 0; i < 65; i++) expect(Math.abs(north[i][0] - south[i][1])).toBeLessThan(.001);
  }
});
