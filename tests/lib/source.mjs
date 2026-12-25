// Načtení kódu ze src/ pro testy proti produkčnímu buildu: Vite preview nevydává
// /src/*.ts ani /node_modules/*, proto se modul sváže v Node (esbuild) a buď se
// naimportuje zde, nebo se vloží do stránky jako skript s globálním jménem.
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// Hodnoty odpovídají produkčnímu buildu Vite; BASE_URL je kořen, kam fixture stránky míří.
const DEFINE = {
  'import.meta.env.PROD': 'true',
  'import.meta.env.DEV': 'false',
  'import.meta.env.MODE': '"production"',
  'import.meta.env.BASE_URL': '"/"',
  'import.meta.env.VITE_REPO_URL': 'undefined',
  'import.meta.env.VITE_REPORT_REPO_URL': 'undefined',
  'import.meta.env.VITE_SITE_URL': 'undefined',
  'import.meta.env.VITE_DATA_FINGERPRINT': 'undefined',
};

const input = (source, virtual) => virtual
  ? { stdin: { contents: source, resolveDir: root, sourcefile: 'virtual-entry.ts' } }
  : { entryPoints: [resolve(root, source)] };

/** Načte modul ze src/ (cesta z kořene repa) nebo virtuální vstup v Node jako ESM. */
export async function loadSourceModule(source, { virtual = false } = {}) {
  const result = await build({
    ...input(source, virtual),
    bundle: true, format: 'esm', platform: 'node', target: 'node18',
    write: false, logLevel: 'silent', define: DEFINE,
  });
  const url = 'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64');
  return import(url);
}

/** Vloží svazek modulu ze src/ do otevřené stránky jako skript s globálním jménem window[globalName]. */
export async function installSourceModule(page, source, globalName, { virtual = false } = {}) {
  const result = await build({
    ...input(source, virtual),
    bundle: true, format: 'iife', globalName, platform: 'browser', target: 'es2022',
    write: false, logLevel: 'silent', define: DEFINE, minify: true,
  });
  await page.addScriptTag({ content: result.outputFiles[0].text });
}
