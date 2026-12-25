import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('./', import.meta.url);
const readJson = file => JSON.parse(readFileSync(new URL(file, root), 'utf8'));
const packages = readJson('package-lock.json').packages;
const eslint = new URL('node_modules/eslint/bin/eslint.js', root);

function installed() {
  let installedPackages;
  try {
    installedPackages = readJson('node_modules/.package-lock.json').packages;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return false;
    throw error;
  }
  return Boolean(installedPackages && existsSync(eslint)
    && Object.keys(installedPackages).every(name => Object.hasOwn(packages, name))
    && Object.entries(packages).every(([name, expected]) => {
      if (!name) return true;
      const actual = installedPackages[name];
      if (!actual) return Boolean(expected.optional);
      return actual.version === expected.version && actual.integrity === expected.integrity
        && existsSync(new URL(`${name}/package.json`, root));
    }));
}

function run(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!installed()) {
  run(process.env.npm_execpath, ['ci', '--prefix', fileURLToPath(root),
    '--include=dev', '--no-audit', '--no-fund', '--prefer-offline']);
}
run(fileURLToPath(eslint), ['--config', fileURLToPath(new URL('eslint.config.mjs', root)),
  'src', 'tests', 'tools', ...process.argv.slice(2)]);
