// Neúspěšný import si prohlížeč pamatuje: bez záznamu v lateModules (vite.config.ts) je každé další „zkusím znovu“ marné.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { entryOnlyCss, inspectLateCss } from '../lib/late-css';
import config from '../../vite.config';

/** Startovní moduly opakuje startLoad.ts a nabídne obnovení stránky; `spolu` je skrytý prototyp. */
const exempt = (file: string, target: string) => file === 'src/core/startupModules.ts' || file === 'src/main.ts'
  || target.endsWith('.json');

it('každý modul stahovaný za běhu dostane druhý pokus s čerstvou adresou', () => {
  const plugin = (config.plugins as unknown as { name?: string; renderDynamicImport?: (o: { targetModuleId: string }) => unknown }[])
    .flat().find((p) => p?.name === 'retry-late-imports')!;
  const missing: string[] = [];
  let checked = 0;
  for (const name of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue;
    const file = join('src', name);
    // `() => import(…)`, `await import(…)`, `void import(…)`; typové `import('…').T` se sem nehodí
    for (const [, path] of readFileSync(file, 'utf8').matchAll(/(?:=>|await|void|return|\?)\s*import\('(\.[^']+)'\)/g)) {
      const base = join(dirname(file), path!);
      const target = existsSync(`${base}.ts`) ? `${base}.ts` : base;
      if (exempt(file, target)) continue;
      checked++;
      if (!plugin.renderDynamicImport!({ targetModuleId: resolve(target) })) missing.push(`${file} → ${target}`);
    }
  }
  expect(checked).toBeGreaterThan(30);
  expect(missing).toEqual([]);
});

it('CSS odložených importů se načte i bez závislostí Vite preloaderu', () => {
  const { entry, modules } = inspectLateCss();
  for (const file of entryOnlyCss) expect(entry.has(resolve(file)), file).toBe(true);
  expect(modules.flatMap(({ name, css }) => css.filter(file => !entry.has(file))
    .map(file => `${name} → ${file}`))).toEqual([]);
});
