// Pevné zábrany mostních parapetů pro hru: npm run data:parapets
// Po změně mostů, světa nebo terénu spusť znovu, jinak spadne tests/unit/solidParapets.test.ts.
import { writeFileSync } from 'node:fs';
import { builtSolidParapets, solidParapetFile } from '../tests/lib/solid-parapets';

const { spans } = await builtSolidParapets();
writeFileSync(new URL('../src/data/solidParapets.json', import.meta.url), solidParapetFile(spans));
console.log(`zapsáno ${Object.values(spans).flat().length} úseček u ${Object.keys(spans).length} parapetů`);
