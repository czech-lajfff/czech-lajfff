// Potraviny na mapě: supermarkety a večerky z OSM se vchodem u stěny domu z vydaných dlaždic. Bez názvů.
// Spouští vite-node (`npm run data:groceries`), přestavba světa není potřeba. Vstup i výstup jsou pod ODbL.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { decodeTile, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { isOpenCanopy } from '../src/world/openCanopy.ts';
import { buildGroceries, exemptAreas } from './lib/groceries.mjs';
import { toLocal } from './lib/proj.mjs';

const opt = (k, def) => process.argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3) ?? def;
const raw = JSON.parse(readFileSync(opt('osm', 'data-raw/osm.json'), 'utf8')), world = opt('world', 'public/data/world/');
const elements = raw.elements ?? raw, pois = [], buildings = [];
for (const file of readdirSync(world).filter(f => /^t_.*\.bin$/.test(f)).sort()) {
  const tile = decodeTile(unpackWorldSync(readFileSync(world + file)));
  pois.push(...tile.pois); buildings.push(...tile.buildings);
}
const { snapshot } = JSON.parse(readFileSync(world + 'index.json', 'utf8'));
const { data, source, dropped } = buildGroceries(elements, pois, buildings, snapshot, isOpenCanopy, exemptAreas(elements, toLocal));
const text = JSON.stringify(data) + '\n';
writeFileSync(opt('out', 'public/data/groceries.json'), text);
const count = list => `${list.length} (supermarkety ${list.filter(s => s[3] > 0).length}, s výjimkou ze svátečního zákazu ${list.filter(s => s[3] === 2).length}, s otevírací dobou ${list.filter(s => s[4] >= 0).length})`;
console.log('OSM ve výřezu:', source, '· na mapě:', count(data.shops));
console.log('do 1 km od Staroměstského náměstí:', count(data.shops.filter(s => Math.hypot(s[1], s[2]) <= 1000)));
console.log('bez stěny v dosahu:', dropped.length, '· bajtů:', Buffer.byteLength(text));
