// Zábrany zábradlí lávek, ramp a schodů pro hru: npm run data:walkrails
// Po změně mostů, světa, terénu nebo výjimek spusť znovu, jinak spadne tests/unit/walkRailRoutes.test.ts.
import { writeFileSync } from 'node:fs';
import { builtSolidParapets } from '../tests/lib/solid-parapets';
import { walkRailFile } from '../tests/lib/walk-rails';

const { bridges, terrain } = await builtSolidParapets();
const file = walkRailFile(bridges, terrain);
writeFileSync(new URL('../src/data/walkRails.json', import.meta.url), file);
console.log(`zapsána zábradlí: ${Object.keys(JSON.parse(file).runs).length}`);
