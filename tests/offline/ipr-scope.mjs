// Rozsah nejdelších kontrol střech IPR. Výsledek závisí jen na vydaných datech a na modulech, které test načítá: když je
// změna v CI nezasáhla, stačí vzorek dlaždic. Mimo CI, bez rodičovského commitu nebo při nejistotě se kontroluje vše.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const SAMPLE = 8;
const EXTENSIONS = ['', '.ts', '.mjs', '.js', '.json', '/index.ts'];
/** vstupy, které nejsou vidět v importech: data, nástroje, pomocné soubory testů a nastavení sestavení */
const ALWAYS = /^(public\/(?!people-ultra\/|textures\/)|tools\/|tests\/(lib|offline|fixtures)\/|tests\/unit\/ipr|[^/]+\.(json|ts|mjs|js)$|\.npmrc$|\.github\/)/;
/** texty hry tvar budov nemění, jen je načítají společné moduly */
const TEXTS = /^src\/i18n\//;
/** překládá i testy; své zdroje uvádí importem i cestou v textu */
const CONFIG = 'vite.config.ts';
const CONFIG_SOURCE = /['"`](?:\.\/)?(src\/[^'"`]+)['"`]/g;
const IMPORT = /(?:\bfrom|\bimport|\bimport\s*\(|\bnew\s+URL\s*\()\s*(?:\/\*.*?\*\/\s*)?['"](\.[^'"?]*)/g;

/** soubory repozitáře, které vstupní soubor načítá přímo i nepřímo; nedohledaný import = null */
export function importClosure(entry, root = '.') {
  const seen = new Set(), queue = [normalize(entry)];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|mjs|js)$/.test(file)) continue;
    for (const [, spec] of readFileSync(join(root, file), 'utf8').matchAll(IMPORT)) {
      const base = normalize(join(dirname(file), spec));
      const found = EXTENSIONS.map((e) => base + e).find((f) => existsSync(join(root, f)) && statSync(join(root, f)).isFile());
      if (!found) {
        if (existsSync(join(root, base))) continue; // složka s daty, tu hlídá ALWAYS
        return null;
      }
      queue.push(found);
    }
  }
  return seen;
}

/** závislosti vstupního souboru a k nim zdroje, které načítá nastavení sestavení; nedohledaná cesta = null */
export function checkedSources(entry, root = '.') {
  const sources = importClosure(entry, root);
  if (!sources || !existsSync(join(root, CONFIG))) return null;
  for (const [, path] of readFileSync(join(root, CONFIG), 'utf8').matchAll(CONFIG_SOURCE)) {
    const found = EXTENSIONS.map((e) => path + e).find((f) => existsSync(join(root, f)) && statSync(join(root, f)).isFile());
    if (!found) {
      if (existsSync(join(root, path))) continue; // složka textů, ty tvar budov nemění
      return null;
    }
    const more = importClosure(found, root);
    if (!more) return null;
    for (const file of more) sources.add(file);
  }
  return sources;
}

/** musí se zkontrolovat všechny dlaždice? `changed` = změněné soubory, null = neznámé */
export function needsFullCheck(changed, closure) {
  return !changed || !closure || changed.some((file) => ALWAYS.test(file) || (closure.has(file) && !TEXTS.test(file)));
}

function changedFiles() {
  if (!process.env.GITHUB_ACTIONS || process.env.IPR_ALL_TILES === '1') return null;
  try {
    return execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', 'HEAD^1', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean);
  } catch { return null; }
}

/** `(pořadí) => boolean`: která dlaždice se má v tomto běhu kontrolovat */
export function tileScope(entry) {
  const full = needsFullCheck(changedFiles(), checkedSources(entry));
  return (index) => full || index % SAMPLE === 0;
}
