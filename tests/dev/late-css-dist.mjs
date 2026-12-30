// Po `vite build`: node tests/dev/late-css-dist.mjs [dist]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import postcss from 'postcss';

import { entryOnlyCss, htmlStyles, inspectLateCss } from '../lib/late-css.ts';

const dist = resolve(process.argv[2] ?? 'dist');
const read = file => readFileSync(file, 'utf8');
const links = htmlStyles(read(resolve(dist, 'index.html')));
assert.ok(links.length, 'V dist/index.html chybí odkaz na CSS');

// Vite může seskupit selektory a odstranit nadbytečné mezery nebo uvozovky.
function selectors(text) {
  const found = new Set();
  postcss.parse(text).walkRules(rule => {
    for (const selector of rule.selectors) {
      found.add(selector.replace(/\s*([>~=,])\s*/g, '$1').replace(/=["']([\w-]+)["']\]/g, '=$1]'));
    }
  });
  return found;
}

const initial = new Set(links.flatMap(href => [...selectors(read(resolve(dist, href.replace(/^\//, ''))))]));
const { modules } = inspectLateCss();
const required = new Set([...entryOnlyCss.map(file => resolve(file)), ...modules.flatMap(module => module.css)]);
for (const file of required) {
  const expected = [...selectors(read(file))];
  assert.ok(expected.length, `${basename(file)} nemá selektory`);
  assert.deepEqual(expected.filter(selector => !initial.has(selector)), [], `${basename(file)} chybí ve vstupním CSS`);
  console.log(`✓ ${basename(file)}: ${expected.length} selektorů v CSS z dist/index.html`);
}
