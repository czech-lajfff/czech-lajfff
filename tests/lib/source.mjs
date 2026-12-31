// Načtení kódu ze src/ pro testy proti produkčnímu buildu: Vite preview nevydává
// /src/*.ts ani /node_modules/*, proto se modul sváže v Node (build z Vite) a naimportuje zde.
import { build } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const VIRTUAL = 'virtual:source-entry';

/** Virtuální vstup s cestami od kořene repa. */
const virtualEntry = (source) => ({
  name: 'source-entry',
  resolveId(id, importer) {
    // lib režim vstup převede na cestu pod kořenem
    if (id.endsWith(VIRTUAL)) return `\0${VIRTUAL}`;
    if (importer === `\0${VIRTUAL}`) return this.resolve(id, resolve(root, 'entry.ts'));
  },
  load: (id) => (id === `\0${VIRTUAL}` ? source : undefined),
});

/** Načte modul ze src/ (cesta z kořene repa) nebo virtuální vstup v Node jako ESM. */
export async function loadSourceModule(source, { virtual = false } = {}) {
  // Bez vite.config.ts a .env: import.meta.env odpovídá produkčnímu buildu s kořenem „/“.
  const result = await build({
    configFile: false, envFile: false, root, mode: 'production', base: '/', logLevel: 'silent', publicDir: false,
    plugins: virtual ? [virtualEntry(source)] : [],
    build: {
      write: false, minify: false, target: 'es2022',
      lib: { entry: virtual ? VIRTUAL : resolve(root, source), formats: ['es'] },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const code = (Array.isArray(result) ? result[0] : result).output[0].code;
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}
