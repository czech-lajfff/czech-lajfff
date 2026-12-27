import { preparedTest } from '../lib/preparedTest';
import { it } from 'vitest';
import { previousIprChecks, publishedCatalogSteps, publishedTileChecks, REBUILD_LIMIT, REBUILD_STEPS, rebuildSteps } from '../offline/ipr-rebuild.mjs';

preparedTest('vydané katalogy mají aktuální otisk pipeline a správné vstupy, objekty a mosty', 3, publishedCatalogSteps);
let checks;
const parts = [0, 1, 2, 3];
it.each(parts)('dlaždice IPR mají ověřené vazby, kóty proti finálnímu terénu a dodržují rozpočet, díl %i', part => {
  checks ??= publishedTileChecks();
  for (let i = part; i < checks.length; i += parts.length) checks[i]();
});
preparedTest('vydané dlaždice a pole manifestů kromě otisku převodníku zůstávají shodné', 4, function* () {
  const checks = previousIprChecks();
  const quarter = Math.ceil(checks.length / 4);
  for (let i = 0; i < 4; i++) {
    yield;
    for (const check of checks.slice(i * quarter, (i + 1) * quarter)) check();
  }
});
preparedTest('čistá přestavba odmítne staré vazby po změně střechy, terénu i základních dat a obnoví shodu', REBUILD_STEPS, rebuildSteps, REBUILD_LIMIT);
