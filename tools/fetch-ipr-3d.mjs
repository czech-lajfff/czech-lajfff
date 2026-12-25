// Jediný síťový krok pro připnuté zdroje vydaných dávek. Zápis výhradně pod zadanou cestu data-raw/ipr-3d.
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ATTRIBUTION, LICENSE, USER_AGENT, fileDigest, json, rawDirectory } from './ipr-3d/sources.mjs';
import { buildingSheetSource } from './ipr-3d/building-sheets.mjs';
import { batchCatalog } from './ipr-3d/batches.mjs';

const raw = process.argv.find(arg => arg.startsWith('--raw='))?.slice(6);
const dir = rawDirectory(raw);
await mkdir(dir, { recursive: true });
const requestedSheets = process.argv.find(arg => arg.startsWith('--sheets='))?.slice(9);
const sheets = requestedSheets === undefined ? [] : requestedSheets.split(',');
if (sheets.some(sheet => !sheet) || new Set(sheets).size !== sheets.length) {
  throw new Error('--sheets musí obsahovat jedinečné kódy listů oddělené čárkou.');
}
const downloads = new Map(Object.entries(batchCatalog().inputs));
const knownFiles = new Set([...downloads.values()].map(source => source.file));
for (const sheet of sheets) {
  const source = buildingSheetSource(sheet);
  if (!knownFiles.has(source.file)) {
    downloads.set(sheet, source);
    knownFiles.add(source.file);
  }
}
const inputs = {};
for (const [kind, source] of downloads) {
  const file = join(dir, source.file), temp = `${file}.${process.pid}.part`;
  try {
    console.log(`Stahuji ${source.file}`);
    const response = await fetch(source.url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(600_000),
    });
    if (!response.ok || !response.body) throw new Error(`${source.file}: HTTP ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temp, { flags: 'wx' }));
    const digest = await fileDigest(temp);
    if (digest.bytes !== source.bytes || digest.sha256 !== source.sha256) {
      throw new Error(`${source.file}: příchozí archiv se neshoduje s připnutou verzí (${digest.bytes} B, SHA-256 ${digest.sha256}).`);
    }
    await rename(temp, file);
    inputs[kind] = { ...source, ...digest };
    console.log(`${source.file}: ${digest.bytes} B, SHA-256 ${digest.sha256}`);
  } finally {
    await rm(temp, { force: true });
  }
}
const manifest = join(dir, 'sources.json');
const tempManifest = `${manifest}.${process.pid}.part`;
try {
  await writeFile(tempManifest, json({ version: 1, license: LICENSE, attribution: ATTRIBUTION, inputs }), { flag: 'wx' });
  await rename(tempManifest, manifest);
} finally {
  await rm(tempManifest, { force: true });
}
