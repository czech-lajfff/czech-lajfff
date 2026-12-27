// Kóty střech pro hru (#1419, docs/VYSKY-IPR.md): public/data/building-heights.json (kóty z rastru IPR Praha, CC BY 4.0)
// a public/data/building-heights-links.json (ID cest a relací OSM, ODbL). Ze stejných vstupů vznikají bajtově stejné soubory.
// Použití: node tools/build-heights.mjs [--osm=data-raw/osm.json] [--world=public/data/world] [--out=public/data]
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { HEIGHTS_FORMAT, packIds } from '../src/data/roofHeightsFile.mjs';
import { decodeTile, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { readRuianRoofs } from './lib/ruianRoofs.mjs';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Kóta domu platí jen se stejným RÚIAN a podlažím a bez výšky v metrech: důvod, proč ji nepoužít, nebo undefined. */
export function staleRoof(tags, { ruian, levels }) {
  if (!tags) return 'v OSM není';
  if (tags['ref:ruian:building'] !== ruian) return 'jiný RÚIAN';
  if (tags['building:levels'] !== levels) return 'jiný počet podlaží';
  if (parseFloat(tags.height) > 1) return 'má výšku v metrech';
  if (tags.min_height || tags['building:min_level']) return 'má odsazenou patu';
  if (tags['building:part'] && tags['building:part'] !== 'no') return 'je část budovy';
}

/** oba soubory z dvojic [ID, [kóta, výška střechy nad okapem nebo null]] seřazených podle ID */
export function heightFiles(pairs) {
  const ids = pairs.map(([id]) => id), asl = pairs.map(([, r]) => r[0]), rise = pairs.map(([, r]) => r[1]);
  const version = createHash('sha256').update(JSON.stringify([ids, asl, rise])).digest('hex').slice(0, 12);
  return {
    heights: {
      format: HEIGHTS_FORMAT, version, count: asl.length,
      license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', attribution: 'datový podklad © IPR Praha',
      source: 'https://www.arcgis.com/home/item.html?id=b5db29c4f156475086de2d25e430d290',
      modified: 'Upraveno: 98. percentil převládající střechy uvnitř obrysu, u ploché střechy její hlavní plocha (kde žádná nepřevládá, medián), zaokrouhleno na 0,1 m; rise = výška střechy nad okapem odvozená ze stejného rastru; odečet 23. 12. 2026. Ručně ověřené kóty: vlastní metoda, odečet 11. 12. 2026 a 23. 12. 2026.',
      unit: 'm n. m.', note: 'rise: výška střechy nad okapem v m, 0 = plochá, null = nezměřená', asl, rise,
    },
    links: {
      format: HEIGHTS_FORMAT, version, count: ids.length,
      license: 'ODbL 1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/', attribution: '© přispěvatelé OpenStreetMap',
      attributionUrl: 'https://www.openstreetmap.org/copyright',
      note: 'ids: první číslo je ID cesty nebo relace OSM, každé další je rozdíl proti předchozímu; pořadí odpovídá kótám v building-heights.json',
      ids: packIds(ids),
    },
  };
}

/** všechny kóty: katalog z rastru, ručně ověřené mají přednost */
export function allRoofs() {
  const roofs = new Map([...readRuianRoofs()].map(([id, [ruian, roofAsl, rise]]) => [id, { ruian, levels: '1', roofAsl, rise }]));
  for (const [id, e] of Object.entries(json(new URL('./data/surveyed-building-roofs.json', import.meta.url)).entries)) roofs.set(+id, { ...e, rise: e.roofRise ?? roofs.get(+id)?.rise });
  return roofs;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
  const roofs = allRoofs(), world = arg('world', 'public/data/world'), out = arg('out', 'public/data');
  const found = new Map(), twice = new Set();
  for (const el of json(arg('osm', 'data-raw/osm.json')).elements) {
    if (!roofs.has(el.id)) continue;
    if (el.type !== 'way' && el.type !== 'relation' || !(el.tags?.building || el.tags?.['building:part'])) continue;
    // Dlaždice typ prvku neukládají: cesta a relace se stejným číslem by dostaly cizí kótu.
    if (found.has(el.id)) twice.add(el.id); else found.set(el.id, el.tags ?? {});
  }
  const drawn = new Set();
  for (const f of readdirSync(world)) if (/^t_-?\d+_-?\d+\.bin$/.test(f))
    for (const b of decodeTile(unpackWorldSync(readFileSync(`${world}/${f}`))).buildings) drawn.add(b.id);
  const pairs = [], skipped = [];
  for (const [id, e] of [...roofs].sort((a, b) => a[0] - b[0])) {
    const why = staleRoof(found.get(id), e) ?? (twice.has(id) ? 'stejné číslo má cesta i relace' : drawn.has(id) ? undefined : 'není v dlaždicích');
    if (why) skipped.push([id, why]); else pairs.push([id, [e.roofAsl, e.rise ?? null]]);
  }
  const { heights, links } = heightFiles(pairs);
  writeFileSync(`${out}/building-heights.json`, JSON.stringify(heights) + '\n');
  writeFileSync(`${out}/building-heights-links.json`, JSON.stringify(links) + '\n');
  console.log(`Kóty střech: ${pairs.length} domů, vynecháno ${skipped.length}, verze ${heights.version}`);
  for (const [id, why] of skipped) console.log(`  ${id}: ${why}`);
}
