// Barvy střech pro hru (#1419, docs/BARVY-STRECH.md): z ortofota ČÚZK zapíše public/data/roof-colours.json
// (© ČÚZK, CC BY 4.0) a public/data/roof-colours-links.json (ID cest OSM, ODbL).
// Použití: node tools/build-roof-colours.mjs --orto=<dlaždice ortofota> [--out=public/data]
// Druh krytiny domů z prvního, okem ověřeného odečtu (tools/data/roof-kinds-checked*.json) se zachová, měří se jen odstín.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { COLOURS_FORMAT, ROOF_TONES } from '../src/data/roofColoursFile.mjs';
import { packIds } from '../src/data/roofHeightsFile.mjs';
import { decodeTile, tileFile } from '../src/data/worldCodec.mjs';
import { wgsToKrovak } from './fetch-dem.mjs';
import { eachPixel, ORTHO_TILE, readPng } from './lib/orthoGreen.mjs';
import { toLatLon } from './lib/proj.mjs';
import { roofTone } from './lib/roofTone.mjs';

const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
const dir = arg('orto'), out = arg('out', 'public/data');
if (!dir) throw new Error('Chybí --orto=… se snímky ortofota.');
const read = (name) => JSON.parse(readFileSync(`tools/data/${name}.json`, 'utf8')), known = read('roof-kinds-checked'), links = read('roof-kinds-checked-links');
if (known.version !== links.version || known.colours.length !== links.ids.length) throw new Error('Ověřené krytiny: soubory k sobě nepatří.');
let last = 0;
const checked = new Map(links.ids.map((d, i) => [last += d, { r: 'red', d: 'grey', l: 'light', g: 'green' }[known.colours[i]]]));

const houses = new Map(), tiles = new Map();
for (const [tx, tz] of JSON.parse(readFileSync('public/data/world/index.json', 'utf8')).list) for (const b of decodeTile(readFileSync(`public/data/world/${tileFile(tx, tz)}`)).buildings) {
  if (houses.has(b.id) || (b.rm?.trim() || b.rc?.trim()) && !checked.has(b.id)) continue; // údaj z OSM má přednost
  const rings = [b.p, ...(b.holes ?? [])].map((r) => { const q = []; for (let i = 0; i < r.length; i += 2) q.push(...wgsToKrovak(...toLatLon(r[i], r[i + 1]))); return q; });
  const house = { rings, px: [] }, x = rings[0].filter((_, i) => !(i % 2)), y = rings[0].filter((_, i) => i % 2);
  houses.set(b.id, house);
  for (let tx = Math.floor(Math.min(...x) / ORTHO_TILE); tx * ORTHO_TILE < Math.max(...x); tx++) for (let ty = Math.floor(Math.min(...y) / ORTHO_TILE); ty * ORTHO_TILE < Math.max(...y); ty++) {
    const key = `${tx}_${ty}`;
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key).push(house);
  }
}
let missing = 0;
for (const [key, list] of tiles) {
  if (!existsSync(`${dir}/${key}.png`)) { missing++; continue; }
  const { w: s, n, q } = readPng(readFileSync(`${dir}/${key}.png`)), [tx, ty] = key.split('_').map(Number), m = s / ORTHO_TILE, inside = new Uint8Array(s * s);
  for (const h of list) {
    const at = [];
    eachPixel(h.rings.map((r) => r.map((v, i) => (i % 2 ? (ty + 1) * ORTHO_TILE - v : v - tx * ORTHO_TILE) * m)), s, (i) => { inside[i] = 1; at.push(i); });
    // okraj střechy (bod se sousedem mimo obrys) se nepočítá
    for (const i of at) if (inside[i - 1] && inside[i + 1] && inside[i - s] && inside[i + s]) h.px.push(q[i * n], q[i * n + 1], q[i * n + 2]);
    for (const i of at) inside[i] = 0;
  }
}
if (missing) throw new Error(`Chybí ${missing} dlaždic ortofota, vydaná data zůstávají beze změny.`);
const pairs = [];
for (const [id, h] of [...houses].sort((a, b) => a[0] - b[0])) {
  const kind = checked.get(id), code = roofTone(h.px, kind) ?? (kind && Object.keys(ROOF_TONES).find((k) => ROOF_TONES[k].kind === kind));
  if (code) pairs.push([id, code]);
}
const ids = packIds(pairs.map(([id]) => id)), colours = pairs.map(([, c]) => c).join('');
const version = createHash('sha256').update(JSON.stringify([ids, colours])).digest('hex').slice(0, 12);
writeFileSync(`${out}/roof-colours.json`, JSON.stringify({
  format: COLOURS_FORMAT, version,
  license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', attribution: '© ČÚZK',
  source: 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO/MapServer',
  modified: 'Upraveno: převažující barva střechy uvnitř obrysu domu zařazená do palety 16 barev, odečet z ortofota 24. 12. 2026; snímek se nešíří.',
  note: 'colours: jeden znak na dům, paleta je v src/data/roofColoursFile.mjs', colours,
}) + '\n');
writeFileSync(`${out}/roof-colours-links.json`, JSON.stringify({
  format: COLOURS_FORMAT, version,
  license: 'ODbL 1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/', attribution: '© přispěvatelé OpenStreetMap',
  attributionUrl: 'https://www.openstreetmap.org/copyright',
  note: 'ids: první číslo je ID cesty OSM, každé další je rozdíl proti předchozímu; pořadí odpovídá znakům v roof-colours.json', ids,
}) + '\n');
const count = {};
for (const [, c] of pairs) count[c] = (count[c] ?? 0) + 1;
console.log(`Barvy střech: ${pairs.length} domů z ${houses.size} bez údaje v OSM, verze ${version}`, count);
