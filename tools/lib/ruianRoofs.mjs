// Katalog kót střech z rastru IPR: kóty (CC BY 4.0) a k nim ID cest a relací OSM s kódy RÚIAN z OSM (ODbL) ve dvou souborech.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { packIds } from '../../src/data/roofHeightsFile.mjs';

const FILE = new URL('../data/ruian-roof-heights.json', import.meta.url);
const linksOf = (file) => (file instanceof URL ? new URL(file.href.replace(/\.json$/, '-links.json')) : file.replace(/\.json$/, '-links.json'));

/** ID cesty nebo relace OSM → [kód RÚIAN, kóta, výška střechy nad okapem] */
export function readRuianRoofs(file = FILE) {
  const { version, asl, rise } = JSON.parse(readFileSync(file, 'utf8')), links = JSON.parse(readFileSync(linksOf(file), 'utf8'));
  if (version !== links.version || asl.length !== links.ids.length || asl.length !== links.ruian.length || asl.length !== rise.length) throw new Error('Katalog kót střech: soubory k sobě nepatří.');
  let id = 0;
  return new Map(asl.map((h, i) => [id += links.ids[i], [links.ruian[i], h, rise[i]]]));
}

/** Zapíše [ID, kód RÚIAN, kóta, výška střechy] seřazené podle ID. */
export function writeRuianRoofs(file, rows) {
  const ids = rows.map((r) => r[0]), ruian = rows.map((r) => r[1]), asl = rows.map((r) => r[2]), rise = rows.map((r) => r[3]);
  const version = createHash('sha256').update(JSON.stringify([ids, asl, rise])).digest('hex').slice(0, 12);
  // po dvaceti hodnotách na řádek, ať je změna katalogu v diffu čitelná
  const write = (f, head, lists) => writeFileSync(f, JSON.stringify(head, null, 2).replace(/\n}$/, '') + Object.entries(lists).map(([k, v]) =>
    `,\n  "${k}": [\n${Array.from({ length: Math.ceil(v.length / 20) }, (_, i) => '    ' + v.slice(i * 20, i * 20 + 20).map((x) => JSON.stringify(x)).join(', ')).join(',\n')}\n  ]`).join('') + '\n}\n');
  write(file, {
    version, license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', attribution: 'datový podklad © IPR Praha',
    source: 'https://www.arcgis.com/home/item.html?id=b5db29c4f156475086de2d25e430d290',
    modified: 'Upraveno: 98. percentil převládající střechy uvnitř obrysu, u ploché střechy její hlavní plocha (kde žádná nepřevládá, medián), v rastru absolutních výšek budov 1 m, zaokrouhleno na 0,1 m; rise = výška střechy nad okapem (0 = plochá); odečet 23. 12. 2026',
  }, { asl, rise });
  write(linksOf(file), {
    version, license: 'ODbL 1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/', attribution: '© přispěvatelé OpenStreetMap',
    note: 'Cesty OSM s building:levels=1 z RÚIAN. ids: první číslo je ID, každé další rozdíl proti předchozímu; ruian: značka ref:ruian:building; pořadí odpovídá kótám ve vedlejším souboru.',
  }, { ids: packIds(ids), ruian });
}
