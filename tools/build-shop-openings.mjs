// Otevírací doba pro dveře: obchody, pasáže a podniky s jídlem z vydaných dlaždic mimo potraviny (ty má groceries.json).
// Spouští vite-node (`npm run data:openings`), přestavba světa není potřeba. Vstup i výstup jsou pod ODbL, bez názvů.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { decodeTile, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { parseHours } from '../src/activities/groceryHours.ts';
import { buildOpenings } from './lib/shop-openings.mjs';

const opt = (k, def) => process.argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3) ?? def;
const raw = JSON.parse(readFileSync(opt('osm', 'data-raw/osm.json'), 'utf8')), world = opt('world', 'public/data/world/'), pois = [];
for (const file of readdirSync(world).filter(f => /^t_.*\.bin$/.test(f)).sort()) pois.push(...decodeTile(unpackWorldSync(readFileSync(world + file))).pois);
const { snapshot } = JSON.parse(readFileSync(world + 'index.json', 'utf8'));
const groceries = new Set(JSON.parse(readFileSync('public/data/groceries.json', 'utf8')).shops.map(s => s[0]));
const { data, source, tagged, unread } = buildOpenings(raw.elements ?? raw, pois, groceries, snapshot, text => !!parseHours(text));
const text = JSON.stringify(data) + '\n';
writeFileSync(opt('out', 'public/data/shop-openings.json'), text);
console.log(`provozoven v dlaždicích ${source}, s otevírací dobou ${tagged}, přečtených ${data.ids.length}, z toho se svátečním zákazem ${data.ban.length}, různých zápisů ${data.hours.length}, bajtů ${Buffer.byteLength(text)}`);
console.log('nepřečtené zápisy, příklady:', unread.slice(0, 12));
