import { preparedTest } from '../lib/preparedTest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';
import type { Entry } from '../../src/i18n/core';
import { cs, en } from '../../src/i18n/dict';
import { HUD } from '../../src/ui/HUD';
import { offerText } from '../../src/ui/touchLogic';

vi.mock('../../src/ui/icons', () => ({ iconizeDom: vi.fn() }));

it('poznámka se zobrazí jako text s nabídkou i samostatně', () => {
  const prompt = { innerHTML: '', classList: { add() {} } };
  const hud = Object.assign(Object.create(HUD.prototype), { prompt });
  const note = 'A & B <východ>';
  const expected = '<div class="prompt-note">A &#38; B &#60;východ&#62;</div>';
  hud.setPrompt(offerText({ label: 'Vstoupit' }, false, 'F').prompt, note);
  expect(prompt.innerHTML).toBe(expected + '<kbd>F</kbd> Vstoupit');
  hud.setPrompt(null, note);
  expect(prompt.innerHTML).toBe(expected);
});

// Popisky jsou prostý text. Formátování z překladu by hráč viděl doslova.
const markup = /<\/?[a-z][^>]*>|&(?:#\d+|#x[\da-f]+|[a-z][\da-z]+);/i;
preparedTest('literály a překlady v nabídkách E/F neobsahují značky ani HTML entity', 5, function* () {
  const formatted = new Set<string>();
  for (const dict of [cs, en]) for (const [key, value] of Object.entries<Entry>(dict)) {
    const texts = typeof value === 'string' ? [value] : Object.values(value);
    if (texts.some(text => markup.test(text))) formatted.add(key);
  }
  const src = join(__dirname, '../../src');
  const problems: string[] = [], sources: { file: string; code: string }[] = [];
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const code = readFileSync(join(src, file), 'utf8');
    if (!code.includes('offerInteraction') && !code.includes('KeyE') && !code.includes('KeyF')) continue;
    sources.push({ file, code });
  }
  const part = Math.ceil(sources.length / 5);
  for (const [i, { file, code }] of sources.entries()) {
    if (i % part === 0) yield;
    const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
    function check(node: ts.Node) {
      if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
        if (markup.test(node.text) || formatted.has(node.text)) {
          const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
          problems.push(`${file}:${line} ${node.text}`);
        }
      }
      ts.forEachChild(node, check);
    }
    function visit(node: ts.Node) {
      // Některé systémy si objekt nabídky připraví předem a předají ho až později.
      if (ts.isObjectLiteralExpression(node) && node.properties.some(p => p.name?.getText(tree) === 'key')) {
        for (const prop of node.properties) {
          if (ts.isPropertyAssignment(prop) && ['label', 'onButton'].includes(prop.name.getText(tree))) check(prop.initializer);
        }
      }
      if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'label' && node.initializer) check(node.initializer);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
          && ts.isIdentifier(node.left) && node.left.text === 'label') check(node.right);
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  expect(problems).toEqual([]);
});
