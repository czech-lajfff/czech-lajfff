// Přidá bezpečně modelovaný Letenský tunel k hotovému roads.bin (výšky do roads-levels.json vedle něj).
// Reprodukovatelný vstup: současný povrchový graf + OSM výřez v fixture.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [base = 'public/data/roads.bin', fixture = 'tests/fixtures/tunnels/letna.json', out = base] = process.argv.slice(2);
const temp = mkdtempSync(path.join(os.tmpdir(), 'letna-roads-'));
try {
  const fragment = path.join(temp, 'fragment');
  execFileSync(process.execPath, [
    'tools/build-roads.mjs', '--letna-model', `--osm=${fixture}`, `--out=${fragment}`,
  ], { cwd: root, stdio: 'inherit' });
  execFileSync(process.execPath, [
    'tools/patch-letna.mjs', base, path.join(fragment, 'roads.bin'), out,
  ], { cwd: root, stdio: 'inherit' });
} finally {
  rmSync(temp, { recursive: true, force: true });
}
