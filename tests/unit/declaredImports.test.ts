// Balík dosažitelný jen přes cizí závislost zmizí s její aktualizací (Vite 8 odebral esbuild a noční golden nešel
// spustit). Skripty, které neběží v CI každého PR, proto kontroluje tento test: co importují, musí být v nejbližším
// package.json.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const manifests = new Map<string, Set<string>>();
function declared(dir: string): Set<string> {
  while (dir !== '.' && !existsSync(join(dir, 'package.json'))) dir = dirname(dir);
  let names = manifests.get(dir);
  if (!names) {
    const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, Record<string, string>>;
    names = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
      .flatMap((key) => Object.keys(json[key] ?? {})));
    manifests.set(dir, names);
  }
  return names;
}

/** Jméno balíku, nebo `undefined` pro relativní, vestavěné a virtuální moduly. */
function packageName(specifier: string) {
  if (!/^(@[\w.-]+\/)?[\w-]/.test(specifier) || /^(virtual|data|file|https?):/.test(specifier) || isBuiltin(specifier)) return;
  return specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
}

const script = /\.(?:ts|mts|js|mjs|cjs)$/;
/** Skripty ve složce bez nainstalovaných balíků (tools/lint a tools/physics-lab mají vlastní). */
const scripts = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : scripts(path);
  return script.test(entry.name) ? [path] : [];
});

it('tests/, tools/, scripts/ a kořenové skripty importují jen balíky ze svého package.json', () => {
  const files = [...['tests', 'tools', 'scripts'].flatMap(scripts),
    ...readdirSync('.', { withFileTypes: true }).filter((e) => e.isFile() && script.test(e.name)).map((e) => e.name)];
  expect(files.length).toBeGreaterThan(1000);
  const missing: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    // rozbor jen u souborů, kde vůbec může být import balíku
    if (!/(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"][@a-z]/.test(text)) continue;
    for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
      const name = packageName(fileName);
      if (!name) continue;
      const known = declared(dirname(file));
      if (!known.has(name) && !known.has(`@types/${name.replace(/^@(.+)\//, '$1__')}`)) missing.push(`${file} → ${name}`);
    }
  }
  expect(missing).toEqual([]);
});
