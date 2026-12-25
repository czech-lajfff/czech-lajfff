import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';

it('zlatá cesta nevyžaduje dynamické importy z vývojového serveru', () => {
  const script = readFileSync(new URL('../dev/golden.mjs', import.meta.url), 'utf8');
  const source = ts.createSourceFile('golden.mjs', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const imports = [];
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      const specifier = ts.isStringLiteralLike(arg) ? arg.text : ts.isTemplateExpression(arg) ? arg.head.text : '';
      if (/^\/(src|tests|node_modules)(\/|$)/.test(specifier)) imports.push(specifier);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  expect(imports).toEqual([]);
});
