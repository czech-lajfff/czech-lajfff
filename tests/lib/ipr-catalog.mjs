import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iprBuildingFile } from '../../src/data/iprTileFiles.mjs';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';

const config = name => JSON.parse(readFileSync(new URL('../../src/data/' + name, import.meta.url)));
const bridges = config('iprBridgeTiles.json');
export const parts = config('iprCatalogParts.json');
export const catalogs = [undefined, ...new Set(Object.values(parts).sort())];
export function roofFile(file) {
  const [, tx, tz] = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(file);
  return iprBuildingFile(+tx, +tz, bridges);
}

// Pro sondy nad všemi střechami. Výběr oddílů určuje registr, ne obsah adresáře.
export function readCatalogs(dir = fileURLToPath(new URL('../../public/data/ipr-3d/', import.meta.url))) {
  return catalogs.map(part => {
    const names = iprCatalogFiles(part);
    const [manifest, links] = names.map(name => JSON.parse(readFileSync(join(dir, name))));
    return { part, names, manifest, links };
  });
}
