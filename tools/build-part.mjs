// Přestaví jen vybrané dlaždice světa a zbytek hotových dat nechá bajtově beze změny (#1404).
// Postup: ze surových dat vybere prvky, které do části zasahují, a jejich okolí, spustí nad nimi nezměněný
// build-world.mjs a výsledek vloží do kopie hotového světa (dlaždice, lod, overview, base, index).
// Než cokoli vloží, ověří, že ze STARÝCH surových dat vyjdou v části přesně dnešní dlaždice. Když ne (jiný snímek,
// jiná verze zlib, příliš malé okolí), skončí chybou. Součty v index.json se mění o rozdíl nové a staré stavby části.
// Vydaná data přímo nepřepisuje: --out nesmí být stejný jako --world.
// Použití: node tools/build-part.mjs --tiles=tx0,tz0,tx1,tz1 --raw=data-raw --out=adresář
//   [--raw-old=surová data, ze kterých vznikl --world; výchozí --raw] [--world=public/data] [--bbox=J,Z,S,V]
//   [--surfaces=tools/data/ground-areas.json.gz] [--terrain=public/data/terrain.bin] [--keep]
// Node musí mít stejný zlib jako vydaná data (Node 22 z nodejs.org, viz docs/audit/prestavba-1.md).
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { decodeBase, decodeLod, decodeOverview, encodeBase, encodeLod, encodeOverview, tileFile } from '../src/data/worldCodec.mjs';
import { SourceOrder, inTiles, mergeEntrances, mergeStations, selectPart } from './lib/worldPart.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
const RAW = arg('raw', 'data-raw'), RAW_OLD = arg('raw-old', RAW), WORLD = arg('world', 'public/data'), OUT = arg('out');
const SURFACES = arg('surfaces', 'tools/data/ground-areas.json.gz'), TERRAIN = arg('terrain', 'public/data/terrain.bin'), BBOX = arg('bbox');
const tiles = arg('tiles')?.split(',').map(Number);
if (!OUT || tiles?.length !== 4 || !tiles.every(Number.isInteger) || tiles[0] > tiles[2] || tiles[1] > tiles[3])
  throw new Error('Použití: node tools/build-part.mjs --tiles=tx0,tz0,tx1,tz1 --raw=data-raw --out=adresář [--raw-old=…] [--world=public/data]');
if (path.resolve(OUT) === path.resolve(WORLD)) throw new Error('--out musí být jiný adresář než --world.');

const run = promisify(execFile);
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const FILES = { osm: 'osm.json', green: 'osm-green.json', street: 'osm-street.json', addr: 'osm-addr.json', pitches: 'osm-pitches.json', fuel: 'osm-fuel.json' };
const byId = (a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id);

async function loadRaw(dir) {
  const raw = {}, head = {};
  for (const [name, file] of Object.entries(FILES)) {
    const at = path.join(dir, file);
    const { elements, ...rest } = existsSync(at) ? await json(at) : { elements: null };
    raw[name] = (elements ?? []).sort(byId);
    head[name] = elements && rest;
  }
  const surfaces = SURFACES !== 'none' && existsSync(SURFACES) ? JSON.parse(gunzipSync(await readFile(SURFACES))) : null;
  raw.surfaces = surfaces?.entries ?? [];
  return { dir, raw, head, surfaces };
}

/** Postaví část do dočasného adresáře a vrátí ji přečtenou. */
async function buildPart(source, temp, name) {
  const { picked, inside, rect } = selectPart(source.raw, tiles);
  const dir = path.join(temp, name), out = path.join(dir, 'out');
  await mkdir(dir, { recursive: true });
  const args = [`--osm=${path.join(dir, FILES.osm)}`, `--out=${out}`, `--terrain=${TERRAIN}`];
  if (BBOX) args.push(`--bbox=${BBOX}`);
  for (const [set, file] of Object.entries(FILES)) {
    if (!source.head[set]) continue;
    await writeFile(path.join(dir, file), JSON.stringify({ ...source.head[set], elements: picked[set] }));
    if (set === 'addr' || set === 'pitches' || set === 'fuel') args.push(`--${set}=${path.join(dir, file)}`);
  }
  const meta = path.join(source.dir, 'osm-meta.json'), parking = path.join(source.dir, 'osm-parizska-parking.json');
  if (existsSync(meta)) await cp(meta, path.join(dir, 'osm-meta.json'), { dereference: true });
  if (existsSync(parking)) args.push(`--parking=${parking}`);
  if (source.surfaces) {
    await writeFile(path.join(dir, 'surfaces.json.gz'), gzipSync(JSON.stringify({ ...source.surfaces, entries: picked.surfaces })));
    args.push(`--surfaces=${path.join(dir, 'surfaces.json.gz')}`);
  }
  const t0 = Date.now();
  await run(process.execPath, ['tools/build-world.mjs', ...args], { cwd: ROOT, maxBuffer: 1 << 26 });
  console.log(`[část] ${name}: ${picked.osm.length} z ${source.raw.osm.length} prvků, stavba ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { dir: path.join(out, 'world'), inside, rect, ...(await readWorld(path.join(out, 'world'))) };
}
async function readWorld(dir) {
  return { index: await json(path.join(dir, 'index.json')), base: decodeBase(await readFile(path.join(dir, 'base.bin'))),
    lod: decodeLod(await readFile(path.join(dir, 'lod.bin'))), overview: decodeOverview(await readFile(path.join(dir, 'overview.bin'))) };
}

const temp = await mkdtemp(path.join(tmpdir(), 'cast-sveta-'));
try {
  const worldDir = path.join(WORLD, 'world');
  const current = await readWorld(worldDir);
  const listOf = (index) => index.list.filter(([tx, tz]) => inTiles(tiles, tx, tz));
  const oldRaw = await loadRaw(RAW_OLD);
  const before = await buildPart(oldRaw, temp, 'stara');

  // Kontrola: stará surová data musejí v části dát přesně dnešní soubory.
  const wrong = [];
  if (JSON.stringify(listOf(before.index)) !== JSON.stringify(listOf(current.index))) wrong.push('seznam dlaždic v index.json');
  for (const [tx, tz] of listOf(current.index)) {
    const file = path.join(before.dir, tileFile(tx, tz));
    if (!existsSync(file) || !(await readFile(file)).equals(await readFile(path.join(worldDir, tileFile(tx, tz))))) wrong.push(tileFile(tx, tz));
  }
  if (wrong.length) throw new Error(`Ze starých surových dat nevychází dnešní část (${wrong.length}): ${wrong.slice(0, 8).join(', ')}`);

  const same = path.resolve(RAW) === path.resolve(RAW_OLD);
  const newRaw = same ? oldRaw : await loadRaw(RAW);
  const after = same ? before : await buildPart(newRaw, temp, 'nova');

  // Změna u okraje části může zasáhnout i sousední dlaždici (zahrádka, zaparkované auto, strom). Ta musí do výběru taky.
  if (!same) {
    const bytes = async (dir, tx, tz) => { const f = path.join(dir, tileFile(tx, tz)); return existsSync(f) ? readFile(f) : Buffer.alloc(0); };
    const near = new Map([...before.index.list, ...after.index.list].filter(([tx, tz]) => !inTiles(tiles, tx, tz)).map(([tx, tz]) => [`${tx},${tz}`, [tx, tz]]));
    const affected = [];
    for (const [tx, tz] of near.values()) {
      const old = await bytes(before.dir, tx, tz);
      // Vzdálenější dlaždice mají v malé stavbě neúplný obsah; posoudit jde jen ty, které jí vyšly celé.
      if (old.equals(await bytes(worldDir, tx, tz)) && !old.equals(await bytes(after.dir, tx, tz))) affected.push(`${tx},${tz}`);
    }
    if (affected.length) throw new Error(`Změna zasahuje i dlaždice mimo výběr: ${affected.join(' ')}. Rozšiř --tiles.`);
  }

  // ---------- sloučení ----------
  const raws = same ? [oldRaw.raw] : [oldRaw.raw, newRaw.raw], insides = same ? [before.inside] : [before.inside, after.inside];
  const order = new SourceOrder(raws, insides), rect = after.rect;
  const outDir = path.join(OUT, 'world');
  await rm(outDir, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await cp(worldDir, outDir, { recursive: true });
  for (const [tx, tz] of listOf(current.index)) await rm(path.join(outDir, tileFile(tx, tz)));
  for (const [tx, tz] of listOf(after.index)) await cp(path.join(after.dir, tileFile(tx, tz)), path.join(outDir, tileFile(tx, tz)));

  const byTile = (a, b) => a.tz - b.tz || a.tx - b.tx;
  const lod = { tiles: [...current.lod.tiles.filter((t) => !inTiles(tiles, t.tx, t.tz)), ...after.lod.tiles.filter((t) => inTiles(tiles, t.tx, t.tz))].sort(byTile) };
  const overview = { bbox: current.overview.bbox };
  for (const k of ['areas', 'roads', 'rails']) overview[k] = order.merge(current.overview[k], after.overview[k]);
  const base = { bbox: current.base.bbox };
  for (const k of ['water', 'bridges', 'bridgeRails', 'passages']) base[k] = order.merge(current.base[k], after.base[k]);
  base.subwayEntrances = mergeEntrances(current.base.subwayEntrances, after.base.subwayEntrances, raws.map((r) => r.osm), rect);
  const files = {};
  for (const [name, bytes] of [['base', encodeBase(base)], ['lod', encodeLod(lod)], ['overview', encodeOverview(overview)]]) {
    await writeFile(path.join(outDir, `${name}.bin`), bytes);
    files[name] = bytes.length;
  }

  const index = { ...current.index, files, list: [...current.index.list.filter(([tx, tz]) => !inTiles(tiles, tx, tz)), ...listOf(after.index)]
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]) };
  const txs = index.list.map((t) => t[0]), tzs = index.list.map((t) => t[1]);
  index.tiles = { minTx: Math.min(...txs), minTz: Math.min(...tzs), maxTx: Math.max(...txs), maxTz: Math.max(...tzs) };
  if (index.fuelStations) index.fuelStations = mergeStations(index.fuelStations, after.index.fuelStations ?? [], raws.map((r) => r.fuel), rect);
  for (const k of ['hotelStars', 'parkingNoWalk']) {
    const merged = order.mergeMap(index[k], after.index[k]);
    if (Object.keys(merged).length) index[k] = merged;
    else delete index[k];
  }
  index.counts = Object.fromEntries(Object.entries(index.counts).map(([k, v]) => [k, v + after.index.counts[k] - before.index.counts[k]]));
  await writeFile(path.join(outDir, 'index.json'), JSON.stringify(index));

  let changed = 0;
  for (const [tx, tz] of index.list) {
    const old = path.join(worldDir, tileFile(tx, tz));
    if (!existsSync(old) || !(await readFile(old)).equals(await readFile(path.join(outDir, tileFile(tx, tz))))) changed++;
  }
  const size = (await Promise.all(listOf(index).map(async ([tx, tz]) => (await stat(path.join(outDir, tileFile(tx, tz)))).size))).reduce((a, b) => a + b, 0);
  console.log(`[část] dlaždice ${tiles.join(',')}: ${listOf(index).length} dlaždic, ${(size / 1e6).toFixed(2)} MB; proti ${WORLD} změněno ${changed} dlaždic`);
} finally {
  if (process.argv.includes('--keep')) console.log(`[část] pracovní soubory: ${temp}`);
  else await rm(temp, { recursive: true, force: true });
}
