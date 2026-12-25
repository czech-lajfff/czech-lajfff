import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { borderProofs } from '../../tools/ipr-3d/border-roofs.mjs';
import { matchBuildingWindow, readBuildingSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { poriciVerifiedCuts } from '../../tools/ipr-3d/porici-verified-cuts.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const read = file => readFileSync('public/data/' + file);
const sha = data => createHash('sha256').update(data).digest('hex');
const proof = borderProofs.find(p => p.slot === 2192);
const { owner, neighbour, ipr, slot, input } = proof;
const world = unpackWorldSync(read('world/' + owner));
const after = decodeIprTile(Uint8Array.from(read('ipr-3d/' + owner)).buffer, 2, -1).get(slot);

// Po dělení v x = 1000 jsou oba trojúhelníky desky 6416 v místním
// dílu na indexech 6 a 8. Obnovit jen úhlopříčku, nikoli souřadnice.
const before = after.slice();
const [a, d, c] = after[6].points, b = after[8].points[2];
before[6] = { kind: 1, points: [b, c, a] };
before[8] = { kind: 1, points: [d, b, a] };

it('Na Poříčí: celý IPRB má stejný obvod, vrcholy a výšky bez obráceného klínu', () => {
  const digest = faces => {
    const borders = new Map([[slot, { owner, neighbour, ipr, input: sha(JSON.stringify(faces)) }]]);
    const files = encodeTiles([{ slot, id: ipr, faces }], { borders });
    expect(files.map(t => t.file)).toEqual([owner]);
    return sha(files[0].bytes);
  };
  expect(sha(world)).toBe(proof.world);
  expect(digest(before)).toBe('fe740c633f53d1c72acd7cb718dabe8b255df6e80cc05ab8527e9777e6210b55');
  expect(digest(after)).toBe('9fdf0c687a6494e41ee26116141b9c610e92472154677a89be1a75dfe3c0e9ca');
  const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
  const old = coverage(skin(before));
  expect(old.overlap).toBeCloseTo(.09, 8);
  expect(cross(before[6].points)[1]).toBeGreaterThan(0);
  expect(skin(after).every(t => cross(t)[1] < 0)).toBe(true);
  const { gap, outside, overlap } = coverage(skin(after), old.shape);
  expect(gap + outside + overlap).toBeLessThan(1e-8);
});

it('nepřijme zaokrouhlený vstup ani jiného souseda', () => {
  const check = changes => poriciVerifiedCuts([{ slot, id: ipr, sheet: proof.sheet, invalid: [], faces: before }],
    new Map([[slot, { owner, neighbour, ipr, input, ...changes }]]));
  expect(() => check({})).toThrow('Jiný vstup Poříčí');
  expect(() => check({ neighbour: 't_2_-2.bin' })).toThrow('Jiný přesah Poříčí');
});

it('obě LOD pokryjí i část za hranicí bez změny okapu a hřebene', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const rec = decodeTile(world).buildings.find(b => b.id === proof.osm);
  const ring = Array.from({ length: rec.p.length / 2 + 1 },
    (_, i) => [rec.p[2 * i % rec.p.length], rec.p[(2 * i + 1) % rec.p.length]]);
  const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  for (const lod of ['near', 'far']) {
    const peak = triangles => Math.max(...triangles.flat().map(p => p[1]));
    expect(peak(roof[lod])).toBe(peak(old[lod]));
    expect(coverage(old[lod]).overlap).toBeCloseTo(.09, 8);
    const { gap, outside, overlap } = coverage(roof[lod], [[ring]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});

// Volitelně s připnutým archivem: stejný výběr i celý BIN, nikoli výřez domu.
if (process.env.IPR_PORICI_RAW) {
  it('zopakuje řez nad původním PolygonZ a zachová ostatní sloty Poříčí', async () => {
    const dir = rawDirectory(process.env.IPR_PORICI_RAW);
    const batch = JSON.parse(readFileSync('tools/ipr-3d/batches/t_2_-1.json'));
    const { objects } = await readBuildingSheets(dir, batch, decodeTerrain(read('terrain.bin')).waterLevelAsl);
    const { rows } = matchBuildingWindow('public/data/world', batch, objects, batch.buildings);
    const accepted = acceptedObjects(rows, objects);
    expect(accepted.map(o => [o.slot, o.id])).toEqual(batch.buildings.map(b => [b.slot, b.iprId]));
    const borders = new Map(borderProofs.filter(p => p.owner === owner).map(p =>
      [p.slot, { owner, neighbour: p.neighbour, ipr: p.ipr, input: p.input }]));
    const verified = poriciVerifiedCuts(accepted, borders);
    expect(borders.get(slot).input).toBe(input);
    for (const [i, o] of accepted.entries()) {
      if (o.slot !== slot) expect(verified.objects[i]).toBe(o);
    }
    const files = encodeTiles(verified.objects, { borders: verified.borders, compactAbove: 16 * 1024 });
    expect(files.map(t => t.file)).toEqual([owner]);
    expect(files[0].bytes.equals(read('ipr-3d/' + owner))).toBe(true);
  }, 60000);
}
