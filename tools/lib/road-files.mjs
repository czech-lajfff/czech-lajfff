// Silniční graf na disku: `x.bin` (OSM, ODbL) a vedle něj `x-levels.json` s výškami tunelů (DMR 5G, CC BY 4.0).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { decodeRoads, encodeRoads, roadLevels } from '../../src/data/roadCodec.mjs';
import { packRoads } from '../../src/data/roadPack.mjs';

export const levelsFile = (file) => file.replace(/\.bin$/, '-levels.json');

/** graf z obou souborů; bez výšek projde jen graf bez tunelů */
export function readRoads(file = 'public/data/roads.bin') {
  const levels = levelsFile(file);
  return decodeRoads(readFileSync(file), existsSync(levels) ? JSON.parse(readFileSync(levels, 'utf8')) : undefined);
}

/** zapíše zabalený graf (vstup encodeRoads) a výšky; graf bez tunelů vedlejší soubor nemá. Vrátí nezabalené bajty grafu. */
export function writeRoads(file, graph) {
  const bytes = encodeRoads(graph), levels = roadLevels(graph);
  writeFileSync(file, packRoads(bytes));
  if (levels) writeFileSync(levelsFile(file), JSON.stringify(levels) + '\n');
  else rmSync(levelsFile(file), { force: true });
  return bytes;
}
