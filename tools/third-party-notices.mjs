#!/usr/bin/env node
// Generuje public/THIRD_PARTY_LICENSES.md pro knihovny, které Vite skutečně zabalí do běhového buildu hry.
// Vychází z importů v src/ (bez testů), doplní přechodné závislosti z package.json balíčků a přečte
// jejich skutečné licence z node_modules. Písmo a textury mají vlastní soubory a datové zdroje LICENSE-DATA.md.
// Použití: node tools/third-party-notices.mjs [--root=.] [--out=public/THIRD_PARTY_LICENSES.md] [--check]
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'public/THIRD_PARTY_LICENSES.md';
const USAGE = {
  three: '3D renderer ve hře',
  earcut: 'triangulace geometrie budov a půdorysů IPR',
  'polygon-clipping': 'ořez a spojování půdorysů ve světě (IPR)',
  splaytree: 'přechodná závislost polygon-clipping',
  'robust-predicates': 'přechodná závislost polygon-clipping',
  '@dimforge/rapier3d-compat': 'fyzika drobných předmětů (Rapier, WASM)',
};
const LICENSE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'LICENCE.md', 'LICENCE.txt', 'COPYING'];
const NOTICE_FILES = ['NOTICE', 'NOTICE.txt', 'NOTICE.md'];
const READMES = ['Readme.md', 'README.md', 'Readme.txt', 'README.txt'];

function walkSources(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSources(file, out);
    else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name) && !/\.(?:test|spec|d)\.[cm]?[jt]sx?$/.test(entry.name)) out.push(file);
  }
  return out;
}

function runtimeImports(root) {
  const names = new Set();
  for (const file of walkSources(path.join(root, 'src')).sort()) {
    const source = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/[^\n]*/g, '$1');
    for (const m of source.matchAll(/(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\bfrom\s+)?['"]([^'"]+)['"]/g)) {
      names.add(m[1]);
    }
    for (const m of source.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) names.add(m[1]);
  }
  return [...names].filter((s) => !s.startsWith('.') && !s.startsWith('/') && !s.startsWith('node:'));
}

function packageName(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function findPackage(root, name, fromDir) {
  let dir = fromDir;
  while (true) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Chybí balíček ${name} v node_modules (spusť npm ci).`);
}

function readLicense(dir, name) {
  for (const file of LICENSE_FILES) {
    const p = path.join(dir, file);
    if (existsSync(p) && statSync(p).isFile()) return readFileSync(p, 'utf8').replace(/\r\n?/g, '\n').trim();
  }
  for (const file of READMES) {
    const p = path.join(dir, file);
    if (!existsSync(p)) continue;
    const text = readFileSync(p, 'utf8').replace(/\r\n?/g, '\n');
    const m = /(?:^|\n)#+\s*Licen[cs]e\s*\n([\s\S]*?)(?=\n#+\s|$)/i.exec(text);
    if (m && /MIT|Permission is hereby granted|Apache License|public domain/i.test(m[1])) return m[1].trim();
  }
  throw new Error(`Balíček ${name} nemá čitelný text licence v ${dir}.`);
}

function readNotices(dir) {
  return NOTICE_FILES.flatMap((file) => {
    const p = path.join(dir, file);
    return existsSync(p) && statSync(p).isFile() ? [{ file, text: readFileSync(p, 'utf8').replace(/\r\n?/g, '\n').trim() }] : [];
  });
}

function repoUrl(repository) {
  if (!repository) return undefined;
  const raw = typeof repository === 'string' ? repository : repository.url;
  if (!raw) return undefined;
  return raw.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/\.git$/, '').replace(/^github:/, 'https://github.com/');
}

function licenseName(meta, text) {
  const declared = typeof meta.license === 'string' ? meta.license : meta.license?.type;
  if (declared) return declared;
  if (/Apache License\s+Version 2\.0/.test(text)) return 'Apache-2.0';
  if (/Permission is hereby granted/.test(text)) return 'MIT';
  if (/public domain|UNLICENSE/i.test(text)) return 'Unlicense';
  return 'viz text';
}

export function bundledPackages(root = REPO) {
  const packages = new Map();
  const visit = (name, fromDir) => {
    if (packages.has(name)) return;
    const dir = findPackage(root, name, fromDir);
    const meta = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const text = readLicense(dir, name);
    packages.set(name, {
      name, version: meta.version, dir, meta,
      license: licenseName(meta, text), licenseText: text,
      notices: readNotices(dir), url: repoUrl(meta.repository),
    });
    for (const dep of Object.keys(meta.dependencies ?? {}).sort()) visit(dep, dir);
  };
  for (const spec of runtimeImports(root).sort()) visit(packageName(spec), root);
  return [...packages.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export function generateThirdPartyLicenses(root = REPO) {
  const packages = bundledPackages(root);
  const lines = [
    '# Licence třetích stran',
    '',
    '<!-- Vygenerováno tools/third-party-notices.mjs z balíčků zabalených do běhového buildu; needitovat ručně. -->',
    '',
    'Tento soubor je v `public/`, a proto je součástí sestavení hry (`dist/`). Obsahuje',
    'skutečné texty licencí a autorské doložky knihoven, které Vite zabalí do běhového JavaScriptu.',
    'Vývojové nástroje (TypeScript, Vite, Vitest, Playwright) se do hry nedistribuují.',
    'Herní data jsou vedle index.html ve [data/](./data/) a jejich zdroje a licence popisuje',
    '[LICENSE-DATA.md](./data/LICENSE-DATA.md); písmo má vlastní text v',
    '[prague-plaque-OFL.txt](./fonts/prague-plaque-OFL.txt).',
    '',
    '| Knihovna | Verze | Licence | Použití |',
    '|---|---|---|---|',
    ...packages.map((p) => `| [\`${p.name}\`](${p.url ?? ''}) | ${p.version} | ${p.license} | ${USAGE[p.name] ?? 'součást běhového buildu'} |`),
    '',
  ];
  for (const p of packages) {
    lines.push(`## ${p.name} ${p.version} — ${p.license}`, '');
    const metas = [
      p.url && `Zdroj: ${p.url}`,
      p.meta.author && `Autor: ${typeof p.meta.author === 'string' ? p.meta.author : p.meta.author.name}`,
      p.meta.copyright && `Copyright: ${p.meta.copyright}`,
    ].filter(Boolean);
    if (metas.length) lines.push(...metas, '');
    lines.push('```text', p.licenseText, '```', '');
    for (const notice of p.notices) lines.push(`### ${notice.file}`, '', '```text', notice.text, '```', '');
  }
  return lines.join('\n').replace(/\n+$/, '\n');
}

function option(name, def) {
  const arg = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
  return arg ? arg.slice(name.length + 3) : def;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(option('root', REPO));
  const out = path.resolve(option('out', path.join(root, OUT)));
  const text = generateThirdPartyLicenses(root);
  if (process.argv.includes('--check')) {
    if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
      console.error(`Zastaralý ${path.relative(root, out)}: spusť node tools/third-party-notices.mjs`);
      process.exit(1);
    }
    console.log(`Licence třetích stran souhlasí: ${path.relative(root, out)}`);
  } else {
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, text);
    console.log(`Zapsáno ${path.relative(root, out)}: ${bundledPackages(root).map((p) => `${p.name}@${p.version}`).join(', ')}`);
  }
}
