import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import config from '../../vite.config';

const src = resolve(__dirname, '../../src');

/** Balíčky, které soubor potřebuje v prohlížeči: statické i odložené importy bez `import type` a typových dotazů. */
function runtimePackages(code: string, name = 'x.ts'): string[] {
  const out: string[] = [];
  const add = (node: ts.Expression | undefined) => {
    if (node && ts.isStringLiteralLike(node) && /^[@a-z]/.test(node.text) && !/^(node|virtual):/.test(node.text)) out.push(node.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause, named = clause?.namedBindings;
      const typeOnly = !!clause && (clause.isTypeOnly
        || (!clause.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every(e => e.isTypeOnly)));
      if (!typeOnly) add(node.moduleSpecifier as ts.Expression);
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) add(node.moduleSpecifier);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(name, code, ts.ScriptTarget.ES2022));
  return out;
}

describe('předpřipravené závislosti vývojového serveru', () => {
  it('pozná statický i odložený import a vynechá typy', () => {
    expect(runtimePackages(`import a from 'a'; import type { B } from 'b'; import { type C } from 'c';
      import './x'; import { readFileSync } from 'node:fs'; type D = typeof import('d');
      const e = () => import('e/sub.js'); export { f } from 'f';`)).toEqual(['a', 'e/sub.js', 'f']);
  });

  describe.sequential('seznam obsahuje každý balíček ze src, jinak by Vite uprostřed testu znovu načetl stránku', () => {
    const parts = [0, 1, 2, 3, 4, 5, 6, 7];
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).sort();
    const included = [...(config.optimizeDeps?.include ?? [])].sort();
    const results = new Map<number, Set<string>>();
    function packages(part: number) {
      const cached = results.get(part);
      if (cached) return cached;
      const used = new Set<string>();
      for (let i = part; i < files.length; i += parts.length) {
        const file = files[i];
        if (!/\.(ts|mjs)$/.test(file) || /\.(d|test)\.m?[tj]s$/.test(file)) continue; // testy leží i v src
        for (const name of runtimePackages(readFileSync(resolve(src, file), 'utf8'), file)) used.add(name);
      }
      results.set(part, used);
      return used;
    }
    it.each(parts)('importy v části %i', part => {
      expect([...packages(part)].filter(name => !included.includes(name))).toEqual([]);
    });
    it('souhrn všech importů přesně odpovídá konfiguraci', () => {
      const used = new Set(parts.flatMap(part => [...packages(part)]));
      expect([...used].sort()).toEqual(included);
    });
  });

  it('neprochází cizí stránky v tools', () => {
    expect(config.optimizeDeps?.entries).toEqual(['index.html', 'tests/dev/**/*.html']);
  });
});
