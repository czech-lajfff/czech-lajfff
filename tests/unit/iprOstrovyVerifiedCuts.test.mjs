import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import polygon from 'polygon-clipping';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { asPolygon, cross } from '../../tools/ipr-3d/geometry.mjs';
import { ostrovyVerifiedCuts } from '../../tools/ipr-3d/ostrovy-verified-cuts.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';

const read = file => readFileSync('public/data/' + file);
const hash = data => createHash('sha256').update(data).digest('hex');
const proof = JSON.parse(readFileSync('tools/ipr-3d/borders/t_-2_1.json')).find(p => p.slot === 652);

it('bez schválení nemění pořadí a odmítne cizí nebo neúplný zdroj přesahu', () => {
  const others = [{ slot: 650 }];
  expect(ostrovyVerifiedCuts(others, new Map())).toBe(others);
  const borders = new Map([[652, proof]]);
  expect(() => ostrovyVerifiedCuts(others, borders)).toThrow(/vstup/);
  const partial = { slot: 652, sheet: '57-1', id: 86162, invalid: [], faces: [] };
  expect(() => ostrovyVerifiedCuts([partial], borders)).toThrow(/vstup/);
});

function checkCover(surface, shape) {
  const { gap, outside, overlap, degenerate } = coverage(surface, shape);
  expect(degenerate).toBe(0);
  expect(gap + outside + overlap).toBeLessThan(1e-8);
}

it('30286926: přesný ořez všech devíti dílů bez změny rovin v obou LOD', () => {
  const world = unpackWorldSync(read('world/t_-2_1.bin'));
  expect(proof).toMatchObject({ osm: 30286926, ipr: 86162, sheet: '57-1',
    owner: 't_-2_1.bin', neighbour: 't_-2_0.bin', world: hash(world) });
  const tile = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-2_1.bin')).buffer, -2, 1);
  const after = tile.get(652);
  // Před změnou pořadí: nejprve celý trojúhelník, potom dvojice
  // z řezu z = 500. Oba severní díly zůstávají na konci.
  const before = after.slice();
  before.splice(4, 3, after[6], after[4], after[5]);
  expect(hash(JSON.stringify(before))).toBe('4e76a83f2d9955289c4608a298e8946f4f09b18525fcb48d76ebbdd6b7a8e366');
  expect(hash(JSON.stringify(after))).toBe('a1b489a0e9c1209b9498e9a459d9f30f713836ceef19b306be93486eb53f032e');

  const rec = decodeTile(world).buildings.find(b => b.id === proof.osm);
  const terrain = decodeTerrain(read('terrain.bin'));
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], rec.p[2 * i + 1]]);
  const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
  const footprint = asPolygon(ring);
  // Původní pořadí dál selže při postupném sjednocení ořezů.
  // Náhradní pořadí operací z D25 musí pokrýt přesně stejné roviny.
  const clipped = before.slice(4, 7).map(({ points }) =>
    polygon.intersection(footprint, asPolygon(points.map(([x, , z]) => [x, z]))));
  expect(() => clipped.reduce((a, b) => polygon.union(a, b))).toThrow(/ring/i);
  const original = fitIprRoof(rec, before, base);
  const roof = fitIprRoof(rec, after, base);
  expect(original.eave).toBeCloseTo(roof.eave, 9);
  expect(fitIprRoof(rec, [...before, before[4]], base)).toBeNull();
  expect(roof.eave).toBeCloseTo(10.3, 9);
  for (const surface of [original.near, original.far, roof.near, roof.far]) {
    checkCover(surface, footprint);
    // Vedle celkového půdorysu ověřit zvlášť každý průnik s OSM.
    // Vrcholy osazeného dílu musejí ležet na původní rovině.
    for (const { points } of before) {
      const [[ax, ay, az]] = points, [nx, ny, nz] = cross(points);
      const clipped = polygon.intersection(footprint, asPolygon(points.map(([x, , z]) => [x, z])));
      expect(clipped.length).toBeGreaterThan(0);
      const part = surface.filter(t => t.every(([x, y, z]) =>
        Math.abs(y - ay + (nx * (x - ax) + nz * (z - az)) / ny) < 1e-8));
      checkCover(part, clipped);
    }
  }
});
