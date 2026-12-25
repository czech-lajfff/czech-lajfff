import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WORLD_SURFACES, WORLD_TERRAIN, hashPipeline, worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const manifest = new URL('../../public/data/world/pipeline.json', import.meta.url);
it.skipIf(!existsSync(manifest))('data světa odpovídají aktuální pipeline (vyžaduje první přestavbu s pipeline.json)', () => {
  expect(JSON.parse(readFileSync(manifest, 'utf8')),
    'Otisk dat světa je zastaralý. Integrátor musí přestavět data z archivovaných vstupů. ' +
    'Postup: https://github.com/czech-lajfff/czech-lajfff/blob/main/docs/WORLD-PIPELINE.md',
  ).toEqual(worldPipelineHash());
});

it('produkční otisk zahrnuje povrchy a DMR výslovně, datové katalogy přes graf čtení a kóty střech IPR vůbec', () => {
  expect(worldPipelineHash()).toEqual(worldPipelineHash([WORLD_SURFACES, WORLD_TERRAIN]));
  // Již sledovaný soubor se při výslovném zařazení do otisku nepřidá podruhé.
  expect(worldPipelineHash([])).toEqual(worldPipelineHash(['tools/data/dog-places.json']));
  // Kóty IPR se do dlaždic nezapisují (#1419), stavba je tedy číst nesmí.
  expect(worldPipelineHash([])).not.toEqual(worldPipelineHash(['tools/data/surveyed-building-roofs.json']));
});

describe('otisk zdrojů pipeline', () => {
  let root: string;
  const entry = 'build.mjs';
  const assets = ['a.json', 'b.json'];
  const write = (name: string, contents: string | Buffer) => {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
  };
  const digest = () => hashPipeline(root, entry, assets);

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'pl-hash-'));
    write(entry, "import { value } from './a.mjs';\nexport { value };\n");
    write('a.mjs', "export { value } from\n './b.mjs';\n");
    write('b.mjs', 'export const value = 1;\n');
    write('a.json', '{"a":1}\n');
    write('b.json', '{"b":1}\n');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('řadí soubory podle cesty bez ohledu na pořadí vstupů', () => {
    expect(digest().files).toBe(5);
    expect(digest()).toEqual(hashPipeline(root, entry, [...assets].reverse()));
  });

  it('do otisku zahrnuje i relativní cestu souboru', () => {
    const before = digest();
    write('c.json', '{"a":1}\n');
    expect(hashPipeline(root, entry, ['c.json', 'b.json']).pipelineHash).not.toBe(before.pipelineHash);
  });

  it('normalizuje LF a CRLF ve zdrojovém kódu i v textových datech', () => {
    const before = digest();
    write('b.mjs', 'export const value = 1;\r\n');
    write('a.json', '{"a":1}\r\n');
    expect(digest()).toEqual(before);
  });

  it('změna tranzitivního importu změní otisk', () => {
    const before = digest();
    write('b.mjs', 'export const value = 2;\n');
    expect(digest().pipelineHash).not.toBe(before.pipelineHash);
  });

  it('otisk nezávisí na absolutní cestě checkoutu', () => {
    const other = mkdtempSync(path.join(tmpdir(), 'pl-hash-jinde-'));
    try {
      cpSync(root, other, { recursive: true });
      expect(hashPipeline(other, entry, assets)).toEqual(digest());
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it('sleduje vnořený dynamický import až ke sdílenému modulu v src/', () => {
    write('b.mjs', 'export const load = () => import(`./tools/lazy.mjs`);');
    write('tools/lazy.mjs', "export const encode = () => import(new URL('../src/data/worldCodec.mjs', import.meta.url));");
    write('src/data/worldCodec.mjs', "export { encode } from '../geo/codec.mjs';");
    write('src/geo/codec.mjs', 'export const encode = () => 1;');
    const before = digest();
    expect(before.files).toBe(8);
    write('src/geo/codec.mjs', 'export const encode = () => 2;');
    expect(digest().pipelineHash).not.toBe(before.pipelineHash);
  });

  it.each([
    ["import { readFile as load } from 'node:fs/promises';", "await load(new URL('./data/surveyed-building-roofs.json', import.meta.url))"],
    ["import { readFileSync } from 'node:fs';", "readFileSync('tools/data/surveyed-building-roofs.json')"],
    ["import * as fs from 'node:fs/promises';", "await fs.readFile('tools/data/surveyed-building-roofs.json')"],
    ["import fs from 'node:fs';", "await fs.promises.readFile('tools/data/surveyed-building-roofs.json')"],
  ])('sleduje datový vstup pro %s', (importFs, read) => {
    write('b.mjs', "export { value } from './tools/roofs.mjs';");
    write('tools/roofs.mjs', `${importFs}\nexport const value = JSON.parse(${read});`);
    const file = 'tools/data/surveyed-building-roofs.json';
    write(file, '{"roofAsl":247.6}\n');
    const before = digest();
    expect(before.files).toBe(7);
    write(file, '{"roofAsl":248.6}\n');
    expect(digest().pipelineHash).not.toBe(before.pipelineHash);
  });

  it('neotiskuje nepoužitý městský doplněk ani cestu konstruovanou pro zápis', () => {
    write('b.mjs', [
      "import { writeFile } from 'node:fs/promises';",
      "export const value = () => writeFile(new URL('./pipeline.json', import.meta.url), 'nový otisk');",
    ].join('\n'));
    const before = digest();
    write('pipeline.json', '{"pipelineHash":"stary"}');
    write('tools/data/ground-areas.json.gz', 'jen pro městský výřez');
    expect(digest()).toEqual(before);
  });

  it('změna datového vstupu v repozitáři změní otisk; binární bajty se nenormalizují', () => {
    const name = 'surfaces.json.gz';
    write(name, Buffer.from([0x00, 0x0d, 0x0a])); // platné UTF-8, ale jde o binární vstup
    const before = hashPipeline(root, entry, [name]);
    write(name, Buffer.from([0x00, 0x0a]));
    expect(hashPipeline(root, entry, [name]).pipelineHash).not.toBe(before.pipelineHash);
  });

  it('ignoruje soubory mimo graf a seznam vstupů, data-raw i node_modules', () => {
    write('b.mjs', [
      "import 'externi-balicek';",
      "import './node_modules/externi-balicek/index.mjs';",
      "import './data-raw/raw.mjs';",
      "import '../nepouzity-mimo-repozitar.mjs';",
      "// import './nepouzity.mjs';",
    ].join('\n'));
    const before = digest();
    for (const name of ['nepouzity.mjs', 'data-raw/raw.mjs', 'node_modules/externi-balicek/index.mjs']) {
      write(name, 'export const value = 3;\n');
    }
    expect(before.files).toBe(5);
    expect(digest()).toEqual(before);
  });
});
