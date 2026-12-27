import { readdirSync, readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { isReleased } from '../../tools/cloudflare-release.mjs';

it('adresy dat včetně workerů procházejí přes dataPath', () => {
  const violations = [];
  for (const file of readdirSync('src', { recursive: true })) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || file === 'data/dataPath.ts') continue;
    const lines = readFileSync('src/' + file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      // Relativní importy zdrojových modulů nejsou adresy veřejných dat.
      const code = line.replace(/(?:from\s*|import\s*\(?\s*)['"][.][^'"]+['"]/g, '');
      if (/^\s*(?:\/\/|\*)/.test(code)) return;
      if (/(?:['"`]|\})\.?\/?data\/(?!LICENSE-DATA\.md\b)/.test(code)) violations.push(file + ':' + (i + 1));
    });
  }
  expect(violations).toEqual([]);
  expect(isReleased('data/LICENSE-DATA.md')).toBe(true);
});
