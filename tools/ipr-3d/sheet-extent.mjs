import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';

// Inventury potřebují přesné meze SHP, v katalogu jsou zaokrouhlené ven na metry.
// Ze souboru o desítkách MB stačí načíst hlavičku.
export async function sheetExtent(rawPath, source) {
  const unzip = spawn('unzip', ['-p', join(rawPath, source.file), `${source.stem}.shp`],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(unzip, 'spawn');
  const header = Buffer.alloc(100);
  let length = 0;
  try {
    for await (const chunk of unzip.stdout) {
      length += chunk.copy(header, length);
      if (length === header.length) break;
    }
  } finally {
    unzip.kill();
  }
  if (length !== header.length || header.readInt32BE(0) !== 9994 || header.readInt32LE(28) !== 1000) {
    throw new Error(`Neplatná SHP hlavička listu ${source.sheet}.`);
  }
  return [36, 44, 52, 60].map(offset => header.readDoubleLE(offset));
}
