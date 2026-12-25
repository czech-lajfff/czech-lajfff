import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { cross, triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { klarovCuts, klarovPlateBatch, verifyKlarovSlot } from '../../tools/ipr-3d/klarov-cuts.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const read = file => readFileSync('public/data/' + file);
const file = 't_-2_-1.bin', slot = 4375, id = 30872463;
const world = unpackWorldSync(read('world/' + file));
const hash = createHash('sha256').update(world).digest('hex');
const after = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -2, -1).get(slot);

// Z vydaného slotu obnovit přesně původní úhlopříčku PolygonZ 40098.
// Ve zbytku střechy se nemění ani pořadí trojúhelníků.
const [c, a, d] = after[4].points, b = after[6].points[1];
const before = after.slice();
before[4] = { kind: 1, points: [b, c, a] };
before[6] = { kind: 1, points: [d, b, a] };

it('U Bílého čápa: zachová lom vnějšího okraje a odstraní jediný obrácený trojúhelník', () => {
  expect(after[6].points).toEqual([d, b, c]);
  expect(cross(before[4].points)[1]).toBeCloseTo(.06, 9);
  expect(coverage(before.map(f => f.points)).overlap).toBeCloseTo(.03, 9);
  expect(coverage(after.map(f => f.points)).overlap).toBeLessThan(1e-8);
  verifyKlarovSlot(before, after);
  expect(() => verifyKlarovSlot(after, after)).toThrow(/původní slot/);
  expect(() => verifyKlarovSlot(before, before)).toThrow(/výsledný slot/);
});

it('nepřijme cizí obrys, vazbu ani jiné vstupní plochy', () => {
  const rows = [{ slot, osmIds: [id], status: 'accepted', candidates: [{ id: 77869 }] }];
  const accepted = [{ slot, id: 77869, invalid: [], sheet: '57-1', faces: before }];
  expect(klarovCuts('t_-3_0.bin', [], accepted, '')).toBe(accepted);
  expect(() => klarovCuts(file, rows, accepted, '')).toThrow(/obrysy/);
  expect(() => klarovCuts(file, [], accepted, hash)).toThrow(/vazba/);
  expect(() => klarovCuts(file, rows, accepted, hash)).toThrow(/vstup/);
});

it('po osazení zachová okap, maximum a detaily, v obou LOD pokryje půdorys právě jednou', () => {
  const rec = decodeTile(world).buildings.find(b => b.id === id);
  const terrain = decodeTerrain(read('terrain.bin'));
  const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  const base = Math.min(...points(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(p => [...points(p), [p[0], p[1]]])];
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  expect(roof.details).toEqual(old.details);
  const peak = triangles => Math.max(...triangles.flat().map(p => p[1]));
  for (const lod of ['near', 'far']) {
    expect(peak(roof[lod])).toBeCloseTo(peak(old[lod]), 9);
    expect(coverage(old[lod], footprint).overlap).toBeGreaterThanOrEqual(LIMIT);
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});

it('odmítne přepojení přes výškový zlom i na stejném čtyřúhelníku', () => {
  const panel = { ...klarovPlateBatch.proofs[1].plates[0], start: 0 };
  const make = y => triangulateFace([[[0, 0, 0], [1, y, 0], [1, 0, 1], [0, 0, 1]]])
    .map(points => ({ kind: 1, points }));
  const cut = y => klarovPlateBatch.cut(make(y), { plates: [panel] });
  expect(cut(.001)).toHaveLength(2);
  expect(() => cut(.003)).toThrow(/Zlom desky/);
});

it.each(klarovPlateBatch.proofs)('Klárov $slot: celý slot před i po, bez přidaných vrcholů a překryvů', proof => {
  const { slot, osm, plates, border } = proof;
  const fixed = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -2, -1).get(slot);
  const old = fixed.slice();
  // Obnovit jen úhlopříčky, nikoliv souřadnice před zaokrouhlením.
  for (const { start, original, changes } of plates) {
    for (const { at, to } of changes) {
      const ring = [];
      at.forEach((i, j) => to[j].forEach((v, k) => { ring[v] = fixed[start + i].points[k]; }));
      for (const i of at) old[start + i] = { kind: 1, points: original[i].map(v => ring[v]) };
    }
  }
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const digest = faces => {
    // Znovu dělit už dekódované plochy, včetně jediné části za z = 0.
    const borders = border && new Map([[slot, { ...border, input: sha(JSON.stringify(faces)) }]]);
    const files = encodeTiles([{ slot, id: proof.ipr, faces }], { borders });
    expect(files.map(t => t.file)).toEqual([file]);
    return sha(files[0].bytes);
  };
  expect(digest(old)).toBe(proof.before);
  expect(digest(fixed)).toBe(proof.output);
  expect(() => verifyRoofCut({ slot, faces: old }, proof, klarovPlateBatch)).toThrow(/vstup slotu/);
  const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
  expect(coverage(skin(old)).overlap).toBeCloseTo(border ? .13 : .30, 8);
  klarovPlateBatch.checkCover(old, fixed, true, proof);
  expect(() => klarovPlateBatch.checkCover(old, old, true, proof)).toThrow();
  const vertices = faces => new Set(skin(faces).flat().map(p => p.join()));
  expect(vertices(fixed)).toEqual(vertices(old));
  if (border) {
    const proofs = JSON.parse(readFileSync('tools/ipr-3d/borders/t_-2_-1.json'));
    expect(proofs.filter(p => p.slot === slot)).toEqual([{ ...border, slot, osm, world: hash, sheet: '57-1' }]);
    expect(border.input).not.toBe(proof.input);
    const parts = encodeTiles([{ slot, faces: fixed }]);
    expect(parts.map(t => t.triangles)).toEqual([40, 1]);
    expect(sha(parts[1].bytes)).toBe('4a36b0c52eee13a3324b6c0a059632a121a94a67eeedcfa8c500e0c965affd23');
  }

  const terrain = decodeTerrain(read('terrain.bin'));
  const rec = decodeTile(world).buildings.find(b => b.id === osm);
  const ring = p => Array.from({ length: p.length / 2 + 1 },
    (_, i) => [p[2 * i % p.length], p[(2 * i + 1) % p.length]]);
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(ring)];
  const base = Math.min(...ring(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const roof = fitIprRoof(rec, fixed, base);
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, footprint);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    if (border) expect(surface.flat().some(p => p[2] > 0)).toBe(true);
  }
});

it('Klárov 4381: přesná XZ zachovají klín PolygonZ 37765 i pokrytí v obou LOD', () => {
  const input = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -2, -1).get(4381);
  const rec = decodeTile(world).buildings.find(b => b.id === 30867772);
  const terrain = decodeTerrain(read('terrain.bin'));
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2*i], rec.p[2*i+1]]);
  const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
  const f32 = p => p.map(Math.fround);
  const skin = input.filter(f => f.kind === 1).map(f => f.points);
  const dm = skin.map(t => t.map(p => p.map(v => Math.round(v * 10) / 10)));
  expect(cross(dm[2])[1]).toBeCloseTo(.13, 9);
  expect(coverage(dm).overlap).toBeGreaterThan(.12);
  expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
  expect(coverage(skin).overlap).toBeLessThan(1e-8);
  const roof = fitIprRoof(rec, input, base);
  expect(roof.eave).toBeCloseTo(15.3, 8);
  for (const surface of [roof.near, roof.far]) {
    expect(surface).toHaveLength(47);
    expect(surface.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
    const { gap, outside, overlap } = coverage(surface, [[[...ring, ring[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});
