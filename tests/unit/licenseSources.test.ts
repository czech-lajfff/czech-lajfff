// Data přibalená ze src/ a data nástrojů (#1222): každý datový soubor a každý zdrojový soubor s poznámkou o cizím
// zdroji má zápis v LICENSE-DATA.md. Soubory v public/ hlídá licenseData.test.ts.
import { expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const DATA_FILE = /\.(json|csv|bin|gz|jpe?g|png|webp|svg|woff2?|ttf|otf|glb|gltf|mp3|ogg|wav)$/i;
const SOURCE_NOTE = /^\s*(?:\/\/|\/?\*).*(?:©|ODbL|CC BY|datový podklad|ortofot)/imu;
/** soubory, které zdroj jen popisují a žádná data neobsahují */
const NO_DATA: Record<string, string> = {
  'src/city/weatherFeed.ts': 'stahuje počasí z Open-Meteo za běhu',
  'src/data/gardenCodec.mjs': 'kodek souborů public/data/gardens/',
  'src/data/regionBuildingsCodec.mjs': 'kodek souboru public/data/region/buildings.bin',
  'src/data/regionCodec.mjs': 'kodek souboru public/data/region/lines.bin',
  'src/data/roofHeightsFile.mjs': 'kodek souborů public/data/building-heights*.json',
  'src/data/roofColoursFile.mjs': 'kodek souborů public/data/roof-colours*.json',
  'src/data/regionTypes.ts': 'popis formátů public/data/region',
  'src/world/gardens.ts': 'čte public/data/gardens/ a spojuje je za běhu s dlaždicí',
};

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const file = path.posix.join(dir, entry.name);
  return entry.isDirectory() ? walk(file) : [file];
});
const register = readFileSync('public/data/LICENSE-DATA.md', 'utf8').split(/\n## Podklady/)[0];
const files = [
  ...walk('src').filter((file) => !file.startsWith('src/i18n/')).filter((file) =>
    DATA_FILE.test(file) || (/\.(ts|mjs)$/.test(file) && SOURCE_NOTE.test(readFileSync(file, 'utf8')))),
  ...walk('tools/data'),
];

it('každý datový soubor v src/ a tools/data má zápis v LICENSE-DATA.md', () => {
  expect(files.length).toBeGreaterThan(50);
  expect(files.filter((file) => !(file in NO_DATA) && !register.includes(`\`${file}\``)), 'soubory bez licence').toEqual([]);
});

it('výjimky a zápisy míří na existující soubory', () => {
  expect(Object.keys(NO_DATA).filter((file) => !files.includes(file))).toEqual([]);
  const section = register.split('## Data a odečty ve zdrojovém kódu')[1].split('\n## ')[0];
  const listed = [...section.matchAll(/`((?:src|tools)\/[^`]+)`/g)].map(([, file]) => file);
  expect(listed.length).toBeGreaterThan(30);
  expect(listed.filter((file) => !existsSync(file))).toEqual([]);
});

it('přehled jmenuje každý list 3D modelu IPR použitý v manifestech', () => {
  const dir = 'public/data/ipr-3d', used = new Map<string, string>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    const { id, file } = value as { id?: unknown; file?: unknown };
    if (typeof id === 'string' && typeof file === 'string') used.set(id, file);
    Object.values(value).forEach(visit);
  };
  for (const name of readdirSync(dir).filter((file) => /^manifest.*\.json$/.test(file)))
    visit(JSON.parse(readFileSync(path.posix.join(dir, name), 'utf8')).inputs);
  expect(used.size).toBeGreaterThan(30);
  expect([...used].filter(([id]) => !register.includes(id)).map(([, file]) => file), 'listy bez zápisu').toEqual([]);
});
