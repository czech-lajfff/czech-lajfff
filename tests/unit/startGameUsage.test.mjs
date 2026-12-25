import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('tlačítko Hrát se aktivuje přes startGame', () => {
  const root = new URL('../', import.meta.url);
  const violations = [];
  for (const file of readdirSync(root, { recursive: true })) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || file === join('unit', 'startGameUsage.test.mjs')) continue;
    const source = readFileSync(new URL(file, root), 'utf8');
    // Přímé Playwright kliknutí, řetězený locator a přímé DOM kliknutí.
    const action = /\.click\(\s*['"`]#start-btn\b|\.(?:locator|querySelector|getElementById)\(\s*['"`]#?start-btn\b[^'"`]*['"`]\s*\)\s*\.\s*(?:click\(|evaluate\([^\n]*\.click\()/g;
    for (const match of source.matchAll(action)) {
      const line = source.slice(0, match.index).split('\n').length;
      violations.push(`${file}:${line}`);
    }
  }
  expect(violations, 'Pro spuštění hry použij tests/lib/start-game.mjs').toEqual([]);
});
