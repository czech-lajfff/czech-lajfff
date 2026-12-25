import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeD182 } from '../lib/ipr-before-d182.mjs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { strahovCuts } from '../../tools/ipr-3d/strahov-cuts.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const { proofs, cut, checkCover } = strahovCuts;
const sha = data => createHash('sha256').update(data).digest('hex');
const bytes = (slot, faces) => encodeTiles([{ slot, faces }])[0].bytes;
const decode = data => decodeIprTile(Uint8Array.from(data).buffer, -5, 0);
const read = file => readFileSync('public/data/' + file);
const world = unpackWorldSync(read('world/t_-5_0.bin'));
const terrain = decodeTerrain(read('terrain.bin'));
const buildings = decodeTile(world).buildings;
const tile = decode(read('ipr-3d/t_-5_0.bin'));

it('vyžaduje původní desku a obrat až na mřížce, ne pouhý překryv', () => {
  const ring = [[-2400, 6, 1.11], [-2402, 7, 5], [-2404, 6, 1.01], [-2402, 6, 1.052]];
  const faces = triangulateFace([ring]).map(points => ({ kind: 1, points }));
  const proof = { ...proofs[0], start: 0 };
  const result = cut(faces, proof);
  const pack = fs => decode(bytes(1, fs)).get(1);
  checkCover(faces, result, false, proof);
  checkCover(pack(faces), pack(result), true, proof);
  expect(() => checkCover(faces, result, true, proof)).toThrow(/Příčina/);
  expect(() => checkCover(pack(faces), pack(result), false, proof)).toThrow(/Příčina/);
  expect(() => checkCover(pack(faces), pack(faces), true, proof)).toThrow(/řez|vrchol|obvodu/);
  const raised = result.map(f => ({ ...f, points: f.points.map(([x, y, z]) => [x, y + 1, z]) }));
  expect(() => checkCover(faces, raised, false, proof)).toThrow(/výšky/);
  const wrong = faces.map(f => structuredClone(f));
  wrong[1].points[0][1]++;
  expect(() => cut(wrong, proof)).toThrow(/vrchol/);
  expect(() => cut([faces[0], { ...faces[1], kind: 2 }], proof)).toThrow(/druh/);
});

const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const peak = tris => Math.max(...tris.flat().map(p => p[1]));
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);

it.each(proofs)('Strahov, PolygonZ $record: oba otisky IPR3, obvod a osazení slotu $slot', proof => {
  const { slot, osm, start, before, after } = proof;
  expect(sha(world)).toBe(strahovCuts.worldHash);
  const fixed = tile.get(slot);
  expect(sha(bytes(slot, fixed))).toBe(proof.output);
  // Z distribuované dávky obnovit přesně i pořadí trojúhelníků před řezem.
  const ring = [];
  after.forEach((indices, i) => indices.forEach((v, j) => { ring[v] = fixed[start + i].points[j]; }));
  const old = fixed.slice();
  before.forEach((indices, i) => { old[start + i] = { kind: 1, points: indices.map(v => ring[v]) }; });
  expect(sha(bytes(slot, old))).toBe(proof.original);
  // Kvantované souřadnice nesmějí projít jako původní měření.
  expect(() => verifyRoofCut({ slot, faces: old }, proof, strahovCuts)).toThrow(/vstup/);
  checkCover(old, fixed, true, proof);
  expect(coverage(skin(old)).overlap).toBeCloseTo([.225, .10, .19, .48][slot - 4617], 8);
  expect(peak(skin(fixed))).toBe(peak(skin(old)));

  const rec = buildings.find(b => b.id === osm);
  const base = Math.min(...points(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(p => [...points(p), [p[0], p[1]]])];
  const roof = fitIprRoof(rec, fixed, base);
  const previous = fitIprRoof(rec, old, base);
  if (slot === 4620) expect(previous).toBeNull();
  else {
    expect(roof.eave).toBe(previous.eave);
    expect(roof.details).toEqual(previous.details);
  }
  expect(peak(roof.near)).toBeCloseTo(peak(roof.far), 9);
  for (const lod of ['near', 'far']) {
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});

it('D133 obnoví původní Strahov a odmítne chybu relativní kóty i záměnu výškového pásma', async () => {
  const { meshes, readBlock } = await import('../../src/data/iprPreciseCut.mjs');
  const spec = meshes.find(b => b.slot === 4629);
  const bytes = beforeD182(read('ipr-3d/t_-5_0.bin'));
  const start = 16 + bytes.readUInt32LE(12);
  expect(start).toBe(spec.base);
  expect(sha(bytes.subarray(16, start))).toBe('d40d9675f3ada699e693a3fc2de1ee835ad00c91c8fec3a573a41865339e713a');
  const block = new DataView(Uint8Array.from(bytes.subarray(start)).buffer);
  expect(readBlock(block, 0, spec, 1000)).toEqual(tile.get(4629));
  for (const heightPage of [0, 2, 4]) {
    expect(() => readBlock(block, 0, { ...spec, heightPage }, 1000)).toThrow();
  }
  for (const y of [0, -1, bytes.readInt16LE(start + 18) + 1]) {
    const bad = Buffer.from(bytes);
    bad.writeInt16LE(y, start + 18);
    expect(() => decode(bad)).toThrow();
  }
});
