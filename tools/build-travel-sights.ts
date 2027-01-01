// Vzdálenější velké památky, na které se čeká u cílů přesunu: npx vite-node tools/build-travel-sights.ts
// Spustit po změně modelů památek, vchodů metra, katalogu míst nebo dat světa (hlídá test travelSights).
import { writeFileSync } from 'node:fs';
import { travelSights } from '../tests/lib/travel-sights';

const list = travelSights();
writeFileSync(new URL('../src/data/travelSights.json', import.meta.url), `[\n${list.map((e) => JSON.stringify(e)).join(',\n')}\n]\n`);
for (const e of list) console.log(e.to, JSON.stringify(e.sights));
