import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkedSources, importClosure, needsFullCheck } from '../offline/ipr-scope.mjs';

describe('rozsah kontrol střech IPR', () => {
  for (const entry of ['tests/offline/ipr-batches-test-support.mjs', 'tests/offline/ipr-gables-test-support.ts']) {
    it(`${entry}: závislosti jdou dohledat a změna střech spustí vše`, () => {
      const closure = checkedSources(entry);
      for (const file of ['src/world/iprRoof.ts', 'src/world/buildingGeometry.ts', 'src/data/ipr3d.ts', 'src/data/worldCodec.mjs']) {
        expect(closure.has(file), file).toBe(true);
        expect(needsFullCheck([file], closure), file).toBe(true);
      }
      for (const file of ['public/data/ipr-3d/x.bin', 'public/data/world/t_0_0.bin', 'public/data/terrain.bin', 'tools/ipr-3d/batches.mjs',
        'tests/lib/ipr-catalog.mjs', 'package-lock.json', 'vite.config.ts', 'tests/unit/iprBatches.test.mjs', '.github/workflows/ci.yml']) {
        expect(needsFullCheck([file], closure), file).toBe(true);
      }
      expect(needsFullCheck(['src/ui/HUD.ts', 'src/i18n/strings/ui.ts', 'src/people/ultra/UltraFigure.ts', 'public/people-ultra/man.glb', 'docs/ULTRA.md'], closure)).toBe(false);
    });
  }
  it('zdroje načítané z vite.config.ts spustí vše, závislosti testu zůstávají', () => {
    for (const entry of ['tests/offline/ipr-batches-test-support.mjs', 'tests/offline/ipr-gables-test-support.ts']) {
      const sources = checkedSources(entry);
      for (const file of importClosure(entry)) expect(sources.has(file), file).toBe(true);
      for (const file of ['src/data/iprRegistryPack.mjs', 'src/transit/tramSupportsPack.ts', 'src/transit/tramSupportsLoader.ts', 'src/transit/tramSupports.json',
        'src/vehicles/parkingZonesLoader.ts', 'src/data/parking-blue-p1.json', 'src/data/parking-mixed-p1.json', 'src/data/terrainZlibBrowser.mjs']) {
        expect(needsFullCheck([file], sources), file).toBe(true);
      }
    }
  });
  it('nedohledaný zdroj nebo chybějící nastavení znamená vše', () => {
    const root = mkdtempSync(join(tmpdir(), 'ipr-scope-'));
    try {
      mkdirSync(join(root, 'src/texty'), { recursive: true });
      for (const f of ['t.mjs', 'src/b.json']) writeFileSync(join(root, f), '');
      writeFileSync(join(root, 'src/a.ts'), "import b from './b.json';");
      expect(checkedSources('t.mjs', root)).toBeNull();
      writeFileSync(join(root, 'vite.config.ts'), "import { a } from './src/a';\nresolve(rootDir, 'src/texty');");
      expect([...checkedSources('t.mjs', root)].sort()).toEqual(['src/a.ts', 'src/b.json', 't.mjs']);
      writeFileSync(join(root, 'vite.config.ts'), "resolve(rootDir, 'src/neni.json');");
      expect(checkedSources('t.mjs', root)).toBeNull();
    } finally { rmSync(root, { recursive: true }); }
  });
  it('při nejistotě kontroluje vše', () => {
    expect(needsFullCheck(null, new Set())).toBe(true);
    expect(needsFullCheck([], null)).toBe(true);
  });
  it('sleduje i dynamické importy a workery, chybějící soubor hlásí jako neznámý', () => {
    const root = mkdtempSync(join(tmpdir(), 'ipr-scope-'));
    try {
      mkdirSync(join(root, 'a'));
      writeFileSync(join(root, 'a/x.ts'), "import type { T } from './y';\nconst z = () => import('../z.mjs');\nnew Worker(new URL('./w.ts', import.meta.url));\nimport d from './d.json';");
      for (const f of ['a/y.ts', 'z.mjs', 'a/w.ts', 'a/d.json']) writeFileSync(join(root, f), '');
      expect([...importClosure('a/x.ts', root)].sort()).toEqual(['a/d.json', 'a/w.ts', 'a/x.ts', 'a/y.ts', 'z.mjs']);
      writeFileSync(join(root, 'z.mjs'), "export * from './neni';");
      expect(importClosure('a/x.ts', root)).toBeNull();
    } finally { rmSync(root, { recursive: true }); }
  });
});
