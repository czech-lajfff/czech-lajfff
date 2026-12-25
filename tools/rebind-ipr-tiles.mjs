// Po přestavbě dlaždic světa převede otisky v public/data/ipr-3d/osm-links*.json a v ověřených řezech tools/ipr-3d, aby hra přesné domy IPR dál přijala.
// Otisk změní jen tam, kde mají všechny domy dlaždice stejná data a pořadí jako dřív; jinak skončí chybou a vazby je třeba přestavět.
// Zmizet smí jen dům bez vazby na IPR (přístřešek zastávky, který kreslí mobiliář). Z base.bin berou vazby jen mosty, ty se nesmí změnit.
// Spuštění: node tools/rebind-ipr-tiles.mjs [--old=origin/main]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeBase, decodeLod, decodeTile } from '../src/data/worldCodec.mjs';
import { unpackWorldSync } from '../src/data/worldPack.mjs';
import { batchCatalog } from './ipr-3d/batches.mjs';
import { hashPipeline } from './lib/pipelineHash.mjs';

const old = process.argv.find((a) => a.startsWith('--old='))?.slice(6) ?? 'origin/main', dir = 'public/data/ipr-3d/';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const plain = (bytes) => { const u = unpackWorldSync(bytes); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); };
const linkFiles = readdirSync(dir).filter((f) => /^osm-links(\..+)?\.json$/.test(f)), links = linkFiles.map((f) => JSON.parse(readFileSync(dir + f, 'utf8')));
const linked = new Set(links.flatMap((l) => l.buildings.map((b) => b.id)));
const plainJson = (value) => JSON.stringify(value, (_, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
const houses = (bytes) => decodeTile(bytes).buildings.map((b) => [b.id, plainJson(b)]);
const gone = [];
/** stejné domy ve stejném pořadí, chybět smí jen ty bez vazby */
function sameHouses(before, now) {
  const next = houses(now), missing = [];
  let k = 0;
  for (const [id, data] of houses(before)) {
    if (next[k]?.[1] === data) k++;
    else if (linked.has(id)) return false;
    else missing.push(id);
  }
  if (k !== next.length) return false;
  gone.push(...missing);
  return true;
}
/** Totéž pro domy v dálce (lod.bin) po jednotlivých dlaždicích. */
function sameFar(before, now) {
  const next = decodeLod(now).tiles, old = decodeLod(before).tiles;
  return old.length === next.length && old.every((t, i) => {
    const u = next[i], kept = new Map(u.buildings.map((b) => [b.id, plainJson(b)])), lost = t.buildings.filter((b) => !kept.has(b.id));
    if (t.tx !== u.tx || t.tz !== u.tz || lost.some((b) => linked.has(b.id))) return false;
    gone.push(...lost.map((b) => b.id));
    return plainJson(t.buildings.filter((b) => kept.has(b.id))) === plainJson(u.buildings);
  });
}
const fresh = new Map(), changed = [];
function rebind(source, previous) {
  if (fresh.has(source)) return fresh.get(source);
  const file = `public/data/${source}`, now = plain(readFileSync(file)), digest = sha(new Uint8Array(now));
  if (digest !== previous) {
    const before = plain(execFileSync('git', ['show', `${old}:${file}`], { maxBuffer: 1 << 28 }));
    if (sha(new Uint8Array(before)) !== previous) throw new Error(`${source}: původní soubor v ${old} neodpovídá otisku ve vazbách.`);
    if (source === 'world/base.bin') {
      if (plainJson(decodeBase(before).bridges) !== plainJson(decodeBase(now).bridges)) throw new Error(`${source}: změnily se mosty, vazby IPR je třeba přestavět.`);
    } else if (!/\/t_-?\d+_-?\d+\.bin$/.test(source) || !sameHouses(before, now)) throw new Error(`${source}: změnily se i domy, vazby IPR je třeba přestavět.`);
    changed.push(source);
  }
  fresh.set(source, digest);
  return digest;
}
const out = new Map();
for (const file of linkFiles) {
  const text = readFileSync(dir + file, 'utf8');
  let next = text;
  for (const [source, previous] of Object.entries(JSON.parse(text).sources)) next = next.replace(`"${source}":"${previous}"`, `"${source}":"${rebind(source, previous)}"`);
  if (next !== text) out.set(dir + file, next);
}
// Ověřené řezy střech a hranice v tools/ipr-3d drží otisk téže dlaždice nebo domů v dálce: převede se za stejné podmínky.
const digest = /\b[0-9a-f]{64}\b/g, pins = execFileSync('git', ['grep', '-lE', '[0-9a-f]{64}', '--', 'tools/ipr-3d'], { encoding: 'utf8' }).trim().split('\n');
const renamed = new Map(), wanted = new Set(pins.flatMap((file) => readFileSync(file, 'utf8').match(digest) ?? []));
for (const file of execFileSync('git', ['diff', '--name-only', old, '--', 'public/data/world'], { encoding: 'utf8' }).trim().split('\n')) {
  const far = file.endsWith('/lod.bin');
  if (!far && !/\/t_-?\d+_-?\d+\.bin$/.test(file)) continue;
  const before = plain(execFileSync('git', ['show', `${old}:${file}`], { maxBuffer: 1 << 28 })), previous = sha(new Uint8Array(before));
  if (!wanted.has(previous)) continue;
  const now = plain(readFileSync(file));
  if (!(far ? sameFar : sameHouses)(before, now)) throw new Error(`${file}: změnily se i domy, ověřené řezy je třeba projít znovu.`);
  renamed.set(previous, sha(new Uint8Array(now)));
}
let pinned = 0;
for (const file of pins) {
  const text = readFileSync(file, 'utf8'), next = text.replace(digest, (d) => renamed.get(d) ?? d);
  if (next !== text) { out.set(file, next); pinned++; }
}
for (const [file, text] of out) writeFileSync(file, text);
// Ověřené řezy patří do otisku převodníku v manifestech. Soubory s domy se nemění, hlídá je ipr-rebuild.mjs.
const { paths } = batchCatalog(), converter = hashPipeline('.', 'tools/build-ipr-3d.mjs', ['package-lock.json', ...paths]).pipelineHash;
let manifests = 0;
for (const file of readdirSync(dir).filter((f) => /^manifest(\..+)?\.json$/.test(f))) {
  const text = readFileSync(dir + file, 'utf8'), next = text.replace(/"converter":"[0-9a-f]{64}"/, `"converter":"${converter}"`);
  if (next !== text) { writeFileSync(dir + file, next); manifests++; }
}
console.log(`Převedeno ${changed.length} dlaždic v ${out.size - pinned} souborech vazeb a otisky v ${pinned} souborech ověřených řezů, zmizelo ${new Set(gone).size} domů bez vazby, otisk převodníku změněn v ${manifests} manifestech.`);
