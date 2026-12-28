// Čas změny každého souboru odvodí z jeho obsahu. Caddy počítá ETag z času a velikosti, takže se
// nezměněné modely a textury po novém vydání znovu nestahují, jen ověří (#1216).
// Použití: node tools/content-times.mjs <složka>
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('Použití: node tools/content-times.mjs <složka>');
let n = 0;
for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath ?? entry.path, entry.name);
  // Celé sekundy mezi lety 1970 a 2004: vrstvy obrazu zlomky zahodí a budoucí čas by Caddy neposlal.
  // Čas 0 a 1 Caddy považuje za neznámý.
  const seconds = 2 + createHash('sha256').update(readFileSync(path)).digest().readUInt32BE(0) % 2 ** 30;
  utimesSync(path, seconds, seconds);
  n++;
}
console.log(`čas podle obsahu nastaven u ${n} souborů`);
