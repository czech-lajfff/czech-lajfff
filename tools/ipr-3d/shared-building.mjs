// Jediný původní obrys Simple 3D Buildings, ve světě rozdělený
// na building:part a zbytek po outlineRest. © přispěvatelé OSM (ODbL).
// Stěny a úplná krytina před řezem © IPR Praha (CC BY 4.0).
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import pc from 'polygon-clipping';
import { buildingFootprint, chooseMatch } from './pilot.mjs';
import { multiArea, overlap } from './geometry.mjs';

const sha = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const proofs = new Map([[425, {
  ipr: 85507, owner: 't_-3_1.bin', neighbour: 't_-3_0.bin',
  source: '2584c703e2c8ea25bb4c12178979f69dc95858eb0c9a142bdcc73db05efde65b',
  members: [
    [30475393, 'e1cbcce92015abf638d3cec660d89ad7b9d9a1b9d9ab3da765d3ea32344018cc'],
    [581974956, '3e245f857885f32df0f061bc7120badb0feb9a1249c270780527a83f1c9ef1eb'],
  ],
}]]);

export function verifySharedSources(selection, records) {
  for (const row of selection) {
    const proof = proofs.get(row.slot);
    if (!proof && row.secondOsmId === undefined) continue;
    assert(proof && proof.ipr === row.iprId && !row.exclude && !row.secondIprId);
    assert.deepEqual([row.id, row.secondOsmId], proof.members.map(([id]) => id));
    const source = records.filter(f => f.id === proof.ipr).map(f => [f.id, f.record, f.type, f.date, f.rings]);
    assert.equal(sha(source.sort((a, b) => a[1] - b[1])), proof.source, 'Změněná Stena nebo Strecha.');
  }
}

// Připojení cizího souseda přes společnou zeď nevytváří další část
// původního obrysu. Samostatné nároky včetně obou členů zůstávají.
export function matchSharedBuilding(row, input, objects) {
  const proof = proofs.get(row.slot);
  assert(proof && proof.ipr === row.iprId && !row.exclude);
  const parts = proof.members.map(([id, hash], i) => {
    const matches = input.filter(b => (b.osmId >>> 0) === (id >>> 0));
    const [b] = matches;
    assert(matches.length === 1 && b.osmId === id && b.file === (i ? proof.neighbour : proof.owner),
      'Chybějící nebo nejednoznačný díl OSM.');
    assert.equal(sha([b.p, ...(b.holes ?? [])].map(r => Array.from(r, c => Math.round(c * 10) / 10))), hash,
      'Změněný obrys dílu OSM.');
    return buildingFootprint(b);
  });
  const shape = pc.union(...parts);
  assert(shape.length === 1 && shape[0].length === 1 && !multiArea(pc.intersection(...parts)));
  const result = chooseMatch(objects.map(o => ({ id: o.id, ...overlap(shape, o.footprint) })),
    { minIou: .65, maxOffset: 3, minGap: .15, expected: proof.ipr });
  const sources = objects.filter(o => o.id === proof.ipr);
  assert(result.status === 'accepted' && sources.length === 1 && !sources[0].invalid.length,
    'Nejednoznačná společná střecha.');
  for (const b of input) {
    assert(overlap(buildingFootprint(b), sources[0].footprint).iou < .50, 'Dvojí nárok na společnou střechu.');
  }
  return { ...result, slot: row.slot, osmIds: proof.members.map(([id]) => id) };
}
