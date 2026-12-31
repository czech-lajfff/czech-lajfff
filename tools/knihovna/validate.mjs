// Nezávislá kontrola před vydáním. Balíček je mimo projekt.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const load = createRequire(resolve(process.argv[2], 'package.json'));
assert.equal(load('gltf-validator/package.json').version, '2.0.0-dev.3.10');
const validator = load('gltf-validator');
const manifest = JSON.parse(readFileSync('web/knihovna/manifest.json'));
for (const [file, info] of Object.entries(manifest)) {
  const data = readFileSync(resolve(process.argv[3] || 'web/vystup/modely', file));
  assert.equal(createHash('sha256').update(data).digest('hex'), info.sha256);
  const { issues } = await validator.validateBytes(data);
  console.log(file, issues.numErrors, 'chyb,', issues.numWarnings, 'varování', issues.messages);
  if (issues.numErrors || issues.numWarnings) process.exitCode = 1;
}
