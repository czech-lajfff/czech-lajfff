// Reprodukovatelná kontrola úplné inventury Prahy 2, dlaždice -1/4.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const boundary = process.env.N04_PRAHA2_GEOJSON ?? 'praha2.geojson';
const dir = mkdtempSync(join(tmpdir(), 'p2-n04-inventory-'));
const reportPath = join(dir, 'report.json'), batchPath = join(dir, 'batch.json'), tsvPath = join(dir, 'inventory.tsv');
const expectedLimit = Number(process.env.N04_MAX_OBJECTS ?? 27);
// Varianta B odebrala pět střech s nejnižší prioritou (sloty 60022–60026); vydané sloty zůstaly.
const expectedSelected = 22;
execFileSync(process.execPath, [join(root, 'tools/ipr-3d/p2-n04-inventory.mjs'),
  `--boundary=${boundary}`, `--report=${reportPath}`, `--batch=${batchPath}`, `--tsv=${tsvPath}`, `--limit=${expectedLimit}`],
{ cwd: root, stdio: 'pipe' });
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const batch = JSON.parse(readFileSync(batchPath, 'utf8'));
const lines = readFileSync(tsvPath, 'utf8').trimEnd().split('\n');
assert.equal(report.district.code, 500089);
assert.equal(report.tile, 't_-1_4.bin');
assert.equal(report.part, 'p2-04');
assert.equal(report.osmRecordsInTile, report.osmRecordsInDistrict);
assert.equal(report.osmRecordsInDistrict, 305);
assert.equal(report.selection.count, expectedSelected);
assert.equal(batch.buildings.length, expectedSelected);
assert.deepEqual(batch.buildings.map(row => row.slot), Array.from({ length: expectedSelected }, (_, i) => 60000 + i));
assert.equal(new Set(batch.buildings.map(row => row.id)).size, expectedSelected);
assert.equal(new Set(batch.buildings.map(row => row.iprId)).size, expectedSelected);
assert.ok(report.variantB.fits);
assert.deepEqual(report.variantB.remove.map(row => row.slot).sort((a, b) => a - b), [60022, 60023, 60024, 60025, 60026]);
assert.deepEqual(new Set(report.variantB.remove.map(row => row.id)), new Set([142322401, 49810768, 49810669, 142323378, 49810694]));
assert.ok(batch.buildings.every(row => Number.isSafeInteger(row.id) && Number.isSafeInteger(row.iprId)));
assert.equal(lines.length, report.osmRecordsInDistrict + 1);
const repeated = report.records.filter(row => row.osmId === 2392645);
assert.equal(repeated.length, 2);
assert.ok(repeated.every(row => row.status === 'fallback'));
for (const id of [142322405, 142322410]) {
  const row = report.records.find(value => value.osmId === id);
  assert.equal(row?.status, 'fallback', String(id));
  assert.match(row.reason, /ipr-gables\.test\.ts/);
}
const chosen = new Set(batch.buildings.map(row => row.id));
assert.ok(report.records.filter(row => chosen.has(row.osmId)).every(row =>
  row.roofFit === 'accepted' && ['existing', 'added'].includes(row.lod1) && row.iprId !== null));
console.log(JSON.stringify({ tile: report.tile, districtRecords: report.osmRecordsInDistrict,
  selected: batch.buildings.length, cameraObjectLimit: expectedLimit, variantB: report.variantB, excludedDuplicateRecords: repeated.length,
  roofFitCounts: report.roofFitCounts, lod1Counts: report.lod1Counts }, null, 2));
