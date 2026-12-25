// Cesty bez veřejného osvětlení podle OSM → public/data/unlit-paths.json (id cest seřazená, každé jako rozdíl od předchozího).
// Patří sem jen cesty s výslovným `lit=no`. Lampy se podél nich nestaví; kde údaj chybí, lampy zůstanou.
// Použití: node tools/build-unlit-paths.mjs [data-raw/osm.json] [public/data/unlit-paths.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { unlitPaths } from './lib/unlitPaths.mjs';

const [src = 'data-raw/osm.json', out = 'public/data/unlit-paths.json'] = process.argv.slice(2);
const ids = unlitPaths(JSON.parse(readFileSync(src, 'utf8')).elements);
writeFileSync(out, JSON.stringify({ v: 1, d: ids.map((id, i) => id - (ids[i - 1] ?? 0)) }) + '\n');
console.log(`${ids.length} cest bez osvětlení → ${out}`);
