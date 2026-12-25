// Jednorázový výřez mobiliáře: node tests/dev/waste-sites.mjs > src/activities/wasteSites.json.
// Sestavuje se z distribuovaných dlaždic, nepoužívá síť a netvoří nové polohy.
import fs from 'node:fs';
import { decodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
const centres = {
  oldTown: [50.0875, 14.4213],
  vinohrady: [50.0753, 14.4374],
  zizkov: [50.0833, 14.4506],
  holesovice: [50.1037, 14.448],
};
const groups = Object.fromEntries(Object.keys(centres).map((k) => [k, []]));
for (const f of fs
  .readdirSync('public/data/world')
  .filter((f) => f.startsWith('t_'))
  .sort()) {
  const a = decodeTile(fs.readFileSync('public/data/world/' + f)).furn;
  if (!a) continue;
  for (let i = 0; i < a.length; i += 4) {
    if (FURN_KINDS[a[i + 2]] !== 'recycling') continue;
    for (const [key, ll] of Object.entries(centres)) {
      const [x, z] = toLocal(...ll);
      if (Math.hypot(a[i] - x, a[i + 1] - z) < 650)
        groups[key].push([a[i], a[i + 1], a[i + 3]].map((v) => +v.toFixed(3)));
    }
  }
}
console.log(JSON.stringify(groups));
