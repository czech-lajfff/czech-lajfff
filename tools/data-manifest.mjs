// Otisk surových vstupů a jejich původ; samotná data zůstávají mimo Git.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAW = 'data-raw';
const MANIFEST = 'tools/data/data-raw.manifest.json';
const VERSION = 1;
const OSM = 'OpenStreetMap přes Overpass API';
const ODBL = 'ODbL 1.0';
const CCBY = 'CC BY 4.0';

// Vazby na výstupy fetch-*.mjs a na ruční stažení PID GTFS podle README.md.
const origins = [
  [/^osm(?:-meta)?\.json$/, OSM, ODBL, 'osm-meta.json'],
  [/^osm-(?:green|nodes|kerbs|street|water|addr|pitches|parizska-parking)\.json$|^tiles\/osm_[^/]+\.json$/, OSM, ODBL],
  [/^region\/osm-region(?:-meta)?\.json$/, OSM, ODBL, 'region/osm-region-meta.json'],
  [/^region\/osm-buildings(?:-meta)?\.json$/, OSM, ODBL, 'region/osm-buildings-meta.json'],
  [/^region\/(?:osm|buildings)\/[^/]+\.json$/, OSM, ODBL],
  [/^region\/worldcover\.(?:bin|json)$/, 'ESA WorldCover 10 m 2021 v200', CCBY, 'region/worldcover.json'],
  [/^dem\/dmr5g_5514_[^/]+\.tif$/, 'ČÚZK DMR 5G (ImageServer)', CCBY],
  [/^dem\/Copernicus_DSM_COG_10_[^/]+_DEM\.tif$/, 'Copernicus GLO-30 DEM (AWS Open Data)', 'Copernicus DEM'],
  [/^gtfs\/[^/]+\.txt$|^(?:gtfs\/)?pid_gtfs\.zip$|^gtfs-meta\.json$/i, 'PID GTFS (https://data.pid.cz/PID_GTFS.zip)', CCBY, 'gtfs-meta.json'],
  [/^praha-(?:latest|\d{6})\.osm\.pbf$/, 'OpenStreetMap přes Geofabrik (Praha)', ODBL],
];

function relativeTo(dir, file) {
  const relative = path.relative(dir, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) ? relative : null;
}

async function listFiles(dir) {
  const files = new Map();
  if (!(await lstat(dir)).isDirectory()) throw new Error(`Kořen dat není běžný adresář: ${dir}`);
  async function visit(prefix) {
    for (const entry of await readdir(path.join(dir, prefix), { withFileTypes: true })) {
      const file = prefix + entry.name;
      if (entry.isDirectory()) await visit(file + '/');
      else if (entry.isFile()) files.set(file, await lstat(path.join(dir, file)));
      else throw new Error(`Nepodporovaný vstup (odkaz nebo zvláštní soubor): ${JSON.stringify(file)}`);
    }
  }
  await visit('');
  return files;
}

async function digest(dir, file) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(path.join(dir, file))) {
    size += chunk.length;
    hash.update(chunk);
  }
  return { sha256: hash.digest('hex'), size };
}

async function readFetchDate(dir, files, file) {
  if (!files.has(file)) return null;
  if (files.get(file).size > 64 * 1024) throw new Error(`Příliš velký soubor metadat: ${file}`);
  const { fetched } = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
  if (fetched === undefined) return null;
  if (typeof fetched !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(fetched)
      || !Number.isFinite(Date.parse(fetched))) throw new Error(`Neplatné datum „fetched“ v ${file}`);
  return fetched;
}

async function writeManifest(rawDir, manifest) {
  if (relativeTo(path.resolve(rawDir), path.resolve(manifest)) !== null)
    throw new Error('Manifest musí být mimo adresář surových dat.');
  const files = await listFiles(rawDir);
  if (!files.size) throw new Error('Adresář surových dat je prázdný.');
  const dates = new Map();
  const entries = [];
  let unknown = 0;
  for (const file of [...files.keys()].sort()) {
    const [, source = null, license = null, meta] = origins.find(([pattern]) => pattern.test(file)) ?? [];
    if (!source) unknown++;
    if (meta && !dates.has(meta)) dates.set(meta, await readFetchDate(rawDir, files, meta));
    const recorded = dates.get(meta) ?? null;
    // Jen odhad: kopie může mít nové mtime, rozbalený GTFS zpravidla nese časy ze ZIPu.
    const estimated = source && meta !== 'gtfs-meta.json' ? files.get(file).mtime.toISOString().slice(0, 10) : null;
    const { sha256, size } = await digest(rawDir, file);
    entries.push({
      dateBasis: recorded ? 'metadata' : estimated ? 'mtime' : null,
      fetched: recorded ?? estimated, license, path: file, sha256, size, source,
    });
  }
  await mkdir(path.dirname(manifest), { recursive: true });
  const tmp = `${manifest}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify({ files: entries, version: VERSION }, null, 2) + '\n', { flag: 'wx' });
    await rename(tmp, manifest);
  } finally {
    await rm(tmp, { force: true });
  }
  console.log(`Zapsáno: ${manifest} (${entries.length} souborů)`);
  if (unknown) console.warn(`Soubory bez známého zdroje a licence: ${unknown} (viz manifest).`);
}

async function checkManifest(rawDir, manifest) {
  const data = JSON.parse(await readFile(manifest, 'utf8'));
  const invalid = () => new Error(`Neplatný nebo nepodporovaný manifest: ${manifest}`);
  if (data?.version !== VERSION || !Array.isArray(data.files) || !data.files.length) throw invalid();
  const expected = new Map();
  for (const entry of data.files) {
    const file = entry?.path;
    if (typeof file !== 'string' || file.split('/').some((p) => p === '' || p === '.' || p === '..')
        || expected.has(file) || !Number.isSafeInteger(entry.size) || entry.size < 0
        || typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) throw invalid();
    expected.set(file, entry);
  }
  const actual = await listFiles(rawDir);
  let differences = 0;
  const report = (label, file) => {
    differences++;
    console.error(`${label}: ${JSON.stringify(file)}`);
  };
  for (const file of [...expected.keys()].sort()) {
    const entry = expected.get(file);
    if (!actual.has(file)) report('Chybí', file);
    else if (actual.get(file).size !== entry.size) report('Změněn (velikost)', file);
    else {
      const { size, sha256 } = await digest(rawDir, file);
      if (size !== entry.size || sha256 !== entry.sha256) report('Změněn (SHA-256)', file);
    }
  }
  for (const file of [...actual.keys()].sort()) if (!expected.has(file)) report('Přebývá', file);
  if (differences) throw new Error(`Manifest nesouhlasí: ${differences} neshod.`);
  console.log(`Manifest souhlasí (${expected.size} souborů).`);
}

export async function checkManifestForBuild(rawDir = RAW, inputs = []) {
  if (!process.argv.includes('--check-manifest')) return;
  const root = path.resolve(rawDir);
  for (const input of inputs.filter(Boolean)) {
    if (relativeTo(root, path.resolve(input)) === null)
      throw new Error(`Vstup je mimo kontrolovaný adresář ${root}: ${input}`);
  }
  await checkManifest(rawDir, MANIFEST);
}

export async function writeManifestAfterFetch(root = '.') {
  if (process.argv.includes('--write-manifest'))
    await writeManifest(path.join(root, RAW), path.join(root, MANIFEST));
}

async function main([command, ...args]) {
  const options = { raw: RAW, manifest: MANIFEST };
  for (const arg of args) {
    const match = /^--(raw|manifest)=(.+)$/.exec(arg);
    if (!match) throw new Error(`Neznámý parametr: ${arg}`);
    options[match[1]] = match[2];
  }
  if (command === 'write') await writeManifest(options.raw, options.manifest);
  else if (command === 'check') await checkManifest(options.raw, options.manifest);
  else throw new Error('Použití: node tools/data-manifest.mjs write|check [--raw=adresář] [--manifest=soubor]');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
