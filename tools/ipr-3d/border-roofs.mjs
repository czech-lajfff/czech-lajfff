// Pouze offline po matchBuildingWindow a acceptedObjects nad celými objekty.
// Listy 56-1, 56-2, 57-1, 57-2 a 58-1: datový podklad © IPR Praha (CC BY 4.0).
// Obrysy a vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import { crossingProofs } from './crossings.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeLod, decodeTile, tileFile, unpackWorldSync } from '../../src/data/worldCodec.mjs';

// Schvaluje se konkrétní dvojice a celý zdroj PŘED dělením (včetně detailů),
// nikoliv obecně dlaždice, pás kolem hranice ani rozsah slotů.
// Výslovný seznam vstupů. hashPipeline zahrne každé čtení do otisku převodu.
function approved(owner, bytes) {
  const rows = JSON.parse(bytes);
  assert(Array.isArray(rows) && rows.length, 'Chybí schválení přesahu.');
  for (const p of rows) {
    assert(p.owner === owner && typeof p.sheet === 'string' && p.sheet.length &&
      Number.isInteger(p.slot) && p.slot > 0 && Number.isSafeInteger(p.osm) && Number.isSafeInteger(p.ipr) &&
      /^[a-f0-9]{64}$/.test(p.world) && /^[a-f0-9]{64}$/.test(p.input), 'Neplatný důkaz přesahu.');
  }
  return rows;
}

export const borderProofs = [
  ...approved('t_-1_-1.bin', readFileSync(new URL('./borders/t_-1_-1.json', import.meta.url))),
  ...approved('t_-1_0.bin', readFileSync(new URL('./borders/t_-1_0.json', import.meta.url))),
  ...approved('t_-1_2.bin', readFileSync(new URL('./borders/t_-1_2.json', import.meta.url))),
  ...approved('t_-1_3.bin', readFileSync(new URL('./borders/t_-1_3.json', import.meta.url))),
  ...approved('t_-1_4.bin', readFileSync(new URL('./borders/t_-1_4.json', import.meta.url))),
  ...approved('t_-2_-1.bin', readFileSync(new URL('./borders/t_-2_-1.json', import.meta.url))),
  ...approved('t_-2_0.bin', readFileSync(new URL('./borders/t_-2_0.json', import.meta.url))),
  ...approved('t_-2_1.bin', readFileSync(new URL('./borders/t_-2_1.json', import.meta.url))),
  ...approved('t_-2_2.bin', readFileSync(new URL('./borders/t_-2_2.json', import.meta.url))),
  ...approved('t_-3_-1.bin', readFileSync(new URL('./borders/t_-3_-1.json', import.meta.url))),
  ...approved('t_-3_0.bin', readFileSync(new URL('./borders/t_-3_0.json', import.meta.url))),
  ...approved('t_-3_1.bin', readFileSync(new URL('./borders/t_-3_1.json', import.meta.url))),
  ...approved('t_-4_-1.bin', readFileSync(new URL('./borders/t_-4_-1.json', import.meta.url))),
  ...approved('t_-4_0.bin', readFileSync(new URL('./borders/t_-4_0.json', import.meta.url))),
  ...approved('t_-5_-1.bin', readFileSync(new URL('./borders/t_-5_-1.json', import.meta.url))),
  ...approved('t_-5_0.bin', readFileSync(new URL('./borders/t_-5_0.json', import.meta.url))),
  ...approved('t_0_-1.bin', readFileSync(new URL('./borders/t_0_-1.json', import.meta.url))),
  ...approved('t_0_-2.bin', readFileSync(new URL('./borders/t_0_-2.json', import.meta.url))),
  ...approved('t_0_0.bin', readFileSync(new URL('./borders/t_0_0.json', import.meta.url))),
  ...approved('t_0_1.bin', readFileSync(new URL('./borders/t_0_1.json', import.meta.url))),
  ...approved('t_0_2.bin', readFileSync(new URL('./borders/t_0_2.json', import.meta.url))),
  ...approved('t_1_-2.bin', readFileSync(new URL('./borders/t_1_-2.json', import.meta.url))),
  ...approved('t_1_-1.bin', readFileSync(new URL('./borders/t_1_-1.json', import.meta.url))),
  ...approved('t_1_0.bin', readFileSync(new URL('./borders/t_1_0.json', import.meta.url))),
  ...approved('t_1_1.bin', readFileSync(new URL('./borders/t_1_1.json', import.meta.url))),
  ...approved('t_1_2.bin', readFileSync(new URL('./borders/t_1_2.json', import.meta.url))),
  ...approved('t_2_-1.bin', readFileSync(new URL('./borders/t_2_-1.json', import.meta.url))),
  ...approved('t_2_-2.bin', readFileSync(new URL('./borders/t_2_-2.json', import.meta.url))),
  ...approved('t_2_0.bin', readFileSync(new URL('./borders/t_2_0.json', import.meta.url))),
];
for (const key of ['slot', 'osm', 'ipr']) {
  assert.equal(new Set(borderProofs.map(p => p[key])).size, borderProofs.length, 'Duplicita přesahu: ' + key);
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Pouze zpětné zabalení. Jiný otisk než u původního PolygonZ: zahrnuje
// pořadí všech 85 kvantovaných ploch, po ořezu se ověří ještě každý díl.
const decodedInputs = new Map([
  [1940, 'af49b4bc5ca8b80e7cbc48ebddc1a676c9352309af7d868f7faec94e1f20623d'],
  [4380, '37c685b2f0aee10d6debdc7cb97aab1c52fed4309ac31362af0885952dd6dc08'],
]);

export function decodedCornerProof(slot, { neighbour, ...proof }, source) {
  const corner = borderProofs.find(p => p.slot === slot && p.neighbours);
  const input = decodedInputs.get(slot);
  assert(neighbour === undefined && input && corner &&
    source?.id === corner.ipr && !('sheet' in source) && !('invalid' in source),
    'Neznámý dekódovaný roh IPRB.');
  assert.deepEqual(proof, { owner: corner.owner, ipr: corner.ipr, input });
  return { ...corner, input };
}

function outlines(tiles) {
  const found = new Map();
  for (const { tx, tz, buildings } of tiles) {
    for (const b of buildings) {
      const proof = borderProofs.find(p => p.osm === b.id);
      if (!proof) continue;
      assert(!found.has(b.id) && tileFile(tx, tz) === proof.owner, 'Nejednoznačný vlastník přesahu OSM.');
      found.set(b.id, b);
    }
  }
  assert.equal(found.size, borderProofs.length, 'Chybí obrys přesahu OSM.');
  return found;
}

export function borderRoofs(objects, matches, tileBySlot, worldDir) {
  const read = file => readFileSync(join(worldDir, file));
  function* details() {
    for (const [tx, tz] of JSON.parse(read('index.json')).list) {
      const file = tileFile(tx, tz), bytes = read(file);
      for (const p of borderProofs) if (p.owner === file) assert.equal(sha(unpackWorldSync(bytes)), p.world, 'Změněný podklad OSM.');
      const tile = decodeTile(bytes);
      assert(tile.tx === tx && tile.tz === tz, 'Zaměněná dlaždice světa.');
      yield tile;
    }
  }
  const near = outlines(details()), far = outlines(decodeLod(read('lod.bin')).tiles);
  const borders = new Map();
  for (const { slot, osm, ipr, owner, neighbour, neighbours, hashes, input, sheet, secondOsmId: other } of borderProofs) {
    const rows = matches.filter(m => m.slot === slot || m.osmIds.includes(osm));
    assert(rows.length === 1 && rows[0].slot === slot && rows[0].status === 'accepted' &&
      rows[0].candidates[0].id === ipr && tileBySlot.get(slot) === owner, 'Neplatná vazba přesahu.');
    assert.deepEqual(rows[0].osmIds, other ? [osm, other] : [osm]);
    const sources = objects.filter(o => o.slot === slot || o.id === ipr);
    const [source] = sources;
    assert(sources.length === 1 && source.slot === slot && source.id === ipr && !source.invalid.length &&
      source.sheet === sheet, 'Neúplný nebo cizí zdroj přesahu.');

    // V LOD1 může být obvod zjednodušený. Připustit jen původní vrcholy
    // ve stejném pořadí; worker v obou LOD použije celý místní obrys.
    const a = near.get(osm), b = far.get(osm);
    assert(a.h === b.h && a.t === b.t && b.p.length >= 6, 'Odlišná budova v LOD1.');
    let j = 0;
    for (let i = 0; i < a.p.length; i += 2) {
      if (a.p[i] === b.p[j] && a.p[i + 1] === b.p[j + 1]) j += 2;
    }
    // U opsaného obdélníku ověřit konkrétní přehled i původní detail.
    const expected = crossingProofs.get(slot);
    if (expected) assert.equal(sha(JSON.stringify(Array.from(b.p))), expected.overview);
    assert(j === b.p.length || (expected && b.p.length === 8), 'Cizí obrys přesahu v LOD1.');
    if (neighbours) {
      assert(!a.minH && !b.minH && !neighbour, 'Neplatný rohový přesah.');
      borders.set(slot, { owner, ipr, input, neighbours, hashes, sheet });
    } else borders.set(slot, { owner, neighbour, ipr, input });
  }
  return borders;
}
