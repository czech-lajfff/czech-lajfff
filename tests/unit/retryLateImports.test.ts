// Skutečný malý build: vyjmenovaný odložený modul má v hotovém souboru druhý pokus, ostatní zůstanou beze změny.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, type Plugin, type Rollup } from 'vite';
import { afterAll, expect, it } from 'vitest';
import { retryLateImports } from '../../tools/lib/retryLateImports';

const root = mkdtempSync(join(tmpdir(), 'retry-late-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
writeFileSync(join(root, 'shared.js'), 'export const shared = { loads: 0 };\n');
writeFileSync(join(root, 'late.js'), "import { shared } from './shared.js';\nexport const late = () => ++shared.loads;\n");
writeFileSync(join(root, 'other.js'), 'export const other = () => 2;\n');
writeFileSync(join(root, 'main.js'), `import { shared } from './shared.js';
// komentář č. 1: import('./late.js')
export const text = "Příliš žluťoučký import('./late.js')";
export const late = () => import('./late.js');
export const other = () => import('./other.js');
export { shared };
`);

async function bundle(...plugins: Plugin[]) {
  const result = await build({
    root, configFile: false, logLevel: 'silent', plugins: [...plugins, retryLateImports(['/late.js'])],
    build: { write: false, lib: { entry: join(root, 'main.js'), formats: ['es'] }, rolldownOptions: { output: { chunkFileNames: '[name]-[hash].js' } } },
  });
  const output = (Array.isArray(result) ? result[0]! : result as Rollup.RollupOutput).output;
  return output.filter((file): file is Rollup.OutputChunk => file.type === 'chunk');
}

it('obalí jen vyjmenovaný modul, text nechá a dva buildy dají stejné názvy', async () => {
  const first = await bundle();
  const main = first.find(chunk => chunk.isEntry)!.code;
  const late = first.find(chunk => chunk.name === 'late')!.fileName;
  const other = first.find(chunk => chunk.name === 'other')!.fileName;
  expect(main).toContain('searchParams.set');
  expect(main).toContain("Příliš žluťoučký import('./late.js')");
  expect(main).not.toMatch(new RegExp(`import\\(\\s*["'\`]\\./${late}`));
  expect(main).toMatch(new RegExp(`import\\(\\s*["'\`]\\./${other}`));
  expect((await bundle()).map(chunk => chunk.fileName)).toEqual(first.map(chunk => chunk.fileName));
});

it.each([
  ['zůstane jen holý import', (file: string) => `import("${file}")`],
  ['obal ztratí druhý pokus', (file: string) => `((path) => import(path))("${file}")`],
  ['druhý pokus jde na stejnou adresu', (file: string) => `((path) => import(path).catch(() => import(path)))("${file}")`],
])('build spadne, když %s', async (_name, load) => {
  // Napodobí změnu tvaru výstupu po `renderChunk`.
  const broken: Plugin = {
    name: 'break-wrapper', enforce: 'post',
    generateBundle: { order: 'pre', handler(_options, output) {
      for (const file of Object.values(output)) {
        if (file.type === 'chunk' && file.isEntry) file.code = `export const late = () => ${load('./' + Object.keys(output).find(name => name.startsWith('late-')))};`;
      }
    } },
  };
  await expect(bundle(broken)).rejects.toThrow('bez druhého pokusu');
});
