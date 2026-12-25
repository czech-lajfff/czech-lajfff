// Zahrady a dvorky rodinných domů z RÚIAN (#1404, docs/ZAHRADY.md) → public/data/gardens/.
// Použití: node tools/build-gardens.mjs --vfr=20261130_OB_554782_UKSH.xml.zip [--orto=<dlaždice ortofota>] [--tiles=-7,-5;-6,-5] [--out=public/data/gardens]
// Hromadný soubor obce (120 MB) je na https://vdp.cuzk.gov.cz; ze stejného vstupu vznikají bajtově stejné soubory.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { encodeGardenOverview, encodeGardens, GARDEN_OVERVIEW, gardenFile } from '../src/data/gardenCodec.mjs';
import { krovakToWgs } from './ipr-3d/projection.mjs';
import { measureCourts } from './lib/courtyards.mjs';
import { classify, toOverview, toTiles } from './lib/gardens.mjs';
import { toLocal } from './lib/proj.mjs';
import { readParcels } from './lib/ruianParcels.mjs';

const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
const vfr = arg('vfr'), out = arg('out', 'public/data/gardens');
const valid = basename(vfr ?? '').match(/(\d{4})(\d\d)(\d\d)/)?.slice(1).map(Number);
if (!valid) throw new Error('Chybí --vfr=… se souborem RÚIAN, který má v názvu datum platnosti.');
const world = new Set(JSON.parse(readFileSync('public/data/world/index.json', 'utf8')).list.map(([x, z]) => `${x},${z}`));
const only = arg('tiles') ? new Set(arg('tiles').split(';')) : world;

// Obrys hranice zájmu je hrubý (S-JTSK je proti mapě hry pootočený), přesně ořezává toTiles.
const wanted = [...only].filter((t) => world.has(t)).map((t) => t.split(',').map(Number));
const buildings = [], ortho = arg('orto'), parcels = await readParcels(vfr, ortho && buildings), pieces = ortho ? measureCourts(parcels, buildings, ortho) : [], corner = (r) => { try { return toLocal(...krovakToWgs(r[0], r[1])); } catch { return null; } };
const gardens = [];
for (const g of classify(parcels, pieces)) {
  const at = corner(g.rings[0]);
  if (!at || !wanted.some(([x, z]) => at[0] > x * 500 - 600 && at[0] < x * 500 + 1100 && at[1] > z * 500 - 600 && at[1] < z * 500 + 1100)) continue;
  gardens.push({ ...g, rings: g.rings.map((r) => { const p = []; for (let i = 0; i < r.length; i += 2) p.push(...toLocal(...krovakToWgs(r[i], r[i + 1]))); return p; }) });
}
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (/^g_-?\d+_-?\d+\.bin$/.test(f)) rmSync(`${out}/${f}`);
const tiles = [], published = [], hash = createHash('sha256');
let bytes = 0, count = 0;
for (const [id, list] of [...toTiles(gardens)].map(([id, l]) => [id.split(',').map(Number), l]).sort(([a], [b]) => a[1] - b[1] || a[0] - b[0])) {
  if (!only.has(id.join()) || !world.has(id.join())) continue;
  const file = encodeGardens(list);
  writeFileSync(`${out}/${gardenFile(...id)}`, file);
  hash.update(file);
  tiles.push(id); published.push([id, list]); bytes += file.length; count += list.length;
}
const overview = encodeGardenOverview(toOverview(published));
writeFileSync(`${out}/${GARDEN_OVERVIEW}`, overview);
hash.update(overview);
writeFileSync(`${out}/index.json`, JSON.stringify({
  format: 1, version: hash.digest('hex').slice(0, 12), license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  attribution: `© ČÚZK, ${valid[0]}`, source: 'https://services.cuzk.gov.cz/vfr',
  modified: `Upraveno: RÚIAN platný k ${valid[2]}. ${valid[1]}. ${valid[0]}; jen druh a obrys pozemku bez čísel parcel, výběr zahrad, parcel rodinných domů a veřejné zeleně (sousední parcely zeleně spojené, obrys zjednodušený na 1,6 m)${ortho ? '; dvory a ostatní plochy rozdělené na trávník a dlažbu podle podílu zelené na Ortofotu ČR (odečet 24. 12. 2026, snímek se nešíří), obrysy ze snímku na 2,2 m a dlážděných dvorů na 2,5 m' : ''}, druh hranice odvozený ze sousední parcely, číslo 0–255 pro vzhled z tvaru, převod do souřadnic simulace, oříznutí na dlaždice, zaokrouhleno na 0,1 m, zeleň a společné dvory na 0,5 m; přehled celé mapy zjednodušený na 1,5 m, zeleň na 2,2 m.`,
  tiles,
}) + '\n');
console.log(`Zahrady: ${count} ve ${tiles.length} dlaždicích, ${(bytes / 1024).toFixed(1)} kB, přehled ${(overview.length / 1024).toFixed(1)} kB`);
