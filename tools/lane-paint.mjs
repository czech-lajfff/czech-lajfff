// Samostatný výběr atributů existujících cest, bez přestavby roads.bin nebo dlaždic. Vstup na stdin:
// osmium tags-filter -R praha-261201.osm.pbf w/highway -f opl | node tools/lane-paint.mjs
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeRoads, WAY } from '../src/data/roadCodec.mjs';
import { laneProfile } from './lib/lane-paint.mjs';

const d = decodeRoads(readFileSync('public/data/roads.bin'), null).ways;
const ids = new Map(Array.from(d.id, (id, i) => [id, i])), groups = new Map();
for await (const line of createInterface({ input: process.stdin })) {
  const id = Number(line.slice(1, line.indexOf(' '))), i = ids.get(id);
  if (i === undefined || !d.lanes[i]) continue;
  const field = line.match(/ T([^ ]*)/);
  if (!field) continue;
  // Použité klíče a hodnoty jsou ASCII, bez escapovaných oddělovačů OPL.
  const tags = Object.fromEntries(field[1].split(',').map(p => p.split('=')));
  const profile = laneProfile(tags, d.lanes[i], !!(d.flags[i] & WAY.ONEWAY));
  if (!profile) continue;
  const key = JSON.stringify(profile);
  if (!groups.has(key)) groups.set(key, { ...profile, ids: [] });
  groups.get(key).ids.push(id);
}
const rows = [...groups.values()];
if (!rows.length) throw Error('Vstup neobsahuje žádné známé cesty se značením');
writeFileSync('src/data/lane-paint.json', '[\n' + rows.map(row => JSON.stringify(row)).join(',\n') + '\n]\n');
