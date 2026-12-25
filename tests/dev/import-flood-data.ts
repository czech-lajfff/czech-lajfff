// Opakovatelný export z archivního JSON ČHMÚ, bez automatického přístupu k síti.
// Použití: npx vite-node tests/dev/import-flood-data.ts -- 2002 /cesta/2002.json > /cesta/vyrez.json
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { floodSource } from '../../src/data/scenarios/floodSources';
import { importChmiHourly } from '../../src/sim/chmiHourly';

const [yearArg, path] = process.argv.slice(2).filter((arg) => arg !== '--');
const year = Number(yearArg);
if ((year !== 2002 && year !== 2013) || !path) throw new Error('Zadej rok scénáře (2002/2013) a cestu k JSON.');
const raw = readFileSync(path);
const { start, end, sha256 } = floodSource(year);
if (createHash('sha256').update(raw).digest('hex') !== sha256) throw new Error('Archiv se liší od doloženého zdroje (SHA-256).');
const archive = importChmiHourly(JSON.parse(raw.toString('utf8')), start, end);
console.log(JSON.stringify(archive, null, 2).replace(/\[\n\s+("[^"]+",)\n\s+([-\d.]+)\n\s+\]/g, '[$1 $2]'));
