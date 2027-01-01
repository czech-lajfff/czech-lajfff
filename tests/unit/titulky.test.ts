// #1222: zdroje z distribuované tabulky LICENSE-DATA.md proti skutečně zobrazeným
// titulkům ve hře a atribuci mapě, v češtině i angličtině. Test nic neomlouvá:
// každý řádek musí mít známý zdroj a každý zdroj musí být v obou jazykových
// variantách titulků i mapy; naopak nesmí titulky/mapa uvádět zdroj, který v
// tabulce není. Chybějící zdroje patří do docs/audit/titulky-1222.md.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cs, en } from '../../src/i18n/dict';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), 'utf8');

type Row = { files: string; source: string; license: string; updates: string };

function licenseRows(): Row[] {
  const section = read('public/data/LICENSE-DATA.md').split(/\n## Podklady/)[0];
  return section.split('\n').flatMap((line) => {
    if (!line.startsWith('|') || line.startsWith('|---') || line.startsWith('| Soubory')) return [];
    const cols = line.slice(1, -1).split('|').map((s) => s.trim());
    if (cols.length < 4) return [];
    return [{ files: cols[0], source: cols[1], license: cols[2], updates: cols[3] }];
  });
}

type Provider = {
  name: string;
  /** zdroj nebo licence v řádku tabulky */
  row: RegExp;
  /** jméno nebo odkaz poskytovatele v titulcích / atribuci mapy (cs i en) */
  credit: RegExp;
};

// Všechny poskytovatele uvedené ve zdrojích nebo licencích distribuované tabulky.
// Geofabrik/Overpass jsou jen distribuční cesta dat OpenStreetMap, nikoli další
// databáze; samostatně se proto neuvádějí.
const PROVIDERS: Provider[] = [
  { name: 'OpenStreetMap', row: /OpenStreetMap|\bOSM\b/, credit: /OpenStreetMap|\bOSM\b/ },
  { name: 'ROPID / PID', row: /\bPID\b|ROPID/, credit: /\bROPID\b|\bPID\b/ },
  { name: 'ČÚZK', row: /ČÚZK/, credit: /ČÚZK/ },
  { name: 'IPR Praha', row: /IPR Praha/, credit: /IPR Praha/ },
  { name: 'Prague City Tourism', row: /Prague City Tourism/, credit: /Prague City Tourism|prague\.eu/ },
  {
    name: 'Praha 7',
    row: /Praha 7|Prahy 7/,
    credit: /Praha 7|Prahy 7|Prague 7|praha7\.cz/,
  },
  {
    name: 'Praha 2',
    row: /Praha 2|Prahy 2/,
    credit: /Praha 2|Prahy 2|Prague 2|Praha 7\/2|praha2\.cz/,
  },
  { name: 'Sportengo', row: /Sportengo/, credit: /Sportengo|sportengo\.cz/ },
  { name: 'Encyklopedie Prahy 2', row: /Encyklopedie Prahy 2/, credit: /Encyklopedie Prahy 2|encyklopedie\.praha2\.cz/i },
  { name: 'Copernicus', row: /Copernicus/, credit: /Copernicus/ },
  { name: 'ESA WorldCover', row: /ESA WorldCover|WorldCover/, credit: /ESA WorldCover|WorldCover/ },
  { name: 'Open-Meteo', row: /Open-Meteo/, credit: /Open-Meteo/ },
  { name: 'ČHMÚ', row: /ČHMÚ/, credit: /ČHMÚ|Czech Hydrometeorological Institute/ },
  { name: 'Úřad pro civilní letectví', row: /Úřadu? pro civilní letectví/, credit: /Úřadu? pro civilní letectví|Czech Civil Aviation Authority/ },
];

// Nahrávky zvuků nejsou podklad mapy; jejich uvedení hlídá samostatný test níže.
const SOUND_ROW = '`audio/*.mp3`';
const dataRows = () => licenseRows().filter((row) => row.files !== '`LICENSE-DATA.md`' && row.files !== SOUND_ROW);
const rowSource = (row: Row) => `${row.source}\n${row.license}`;

const tableProviders = () => {
  const rows = dataRows();
  expect(rows.length).toBeGreaterThan(30);
  const unmatched = rows.filter((row) => !PROVIDERS.some((p) => p.row.test(rowSource(row))));
  expect(unmatched.map((row) => row.files), 'řádky tabulky bez známého zdroje').toEqual([]);
  const present = new Set(PROVIDERS.filter((p) => rows.some((row) => p.row.test(rowSource(row)))).map((p) => p.name));
  expect(PROVIDERS.filter((p) => !present.has(p.name)).map((p) => p.name), 'poskytovatelé bez řádku v tabulce').toEqual([]);
  return present;
};

const html = read('index.html');
const mapKeys = [...html.matchAll(/data-i18n(?:-html)?="(map\.attribution\w*)"/g)]
  .map(([, key]) => key as keyof typeof cs)
  .filter(key => key !== 'map.attributionFull');

type Surface = {
  name: string;
  keys: readonly (keyof typeof cs)[];
};

const SURFACES: Surface[] = [
  {
    // Titulky na úvodní obrazovce: oba samostatně překládané bloky v index.html.
    name: 'titulky na úvodní obrazovce',
    keys: [...html.matchAll(/data-i18n-html="(ui\.credits|ui\.outdoorFitnessCredits)"/g)]
      .map(([, key]) => key as keyof typeof cs),
  },
  {
    // Telefon -> Data a licence (plné titulky dostupné ve hře).
    name: 'telefonní titulky',
    keys: ['phone.credits.body'],
  },
  {
    // Skutečné řádky plné atribuce pod mapou v index.html.
    name: 'atribuce na mapě',
    keys: mapKeys,
  },
];

function entryText(value: unknown): string {
  return typeof value === 'string' ? value : Object.values(value as Record<string, string>).join('\n');
}

function surfaceText(surface: Surface, lang: 'cs' | 'en'): string {
  const dict = lang === 'cs' ? cs : en;
  return surface.keys.map((key) => entryText(dict[key])).join('\n');
}

function mismatch(surface: Surface, lang: 'cs' | 'en') {
  const table = tableProviders();
  const text = surfaceText(surface, lang);
  const present = new Set(PROVIDERS.filter((p) => p.credit.test(text)).map((p) => p.name));
  return {
    missing: [...table].filter((name) => !present.has(name)),
    extra: [...present].filter((name) => !table.has(name)),
  };
}

describe('#1222 zdroje LICENSE-DATA.md proti titulkům ve hře a atribuci mapě', () => {
  it('krátká atribuce uvádí OpenStreetMap a odkazuje na úplný seznam', () => {
    expect(html).toMatch(/class="bigmap-attribution-compact"[^>]*>[^<]*OpenStreetMap/);
    const href = html.match(/id="bigmap-attribution-link"[^>]*href="([^"]+)"/)?.[1];
    expect(href).toBe('./data/LICENSE-DATA.md');
    expect(read('public', href!)).toBe(read('public/data/LICENSE-DATA.md'));
    expect(tableProviders().size).toBe(PROVIDERS.length);
  });

  it('nahrávky zvuků jsou CC0 a telefonní titulky je uvádějí v obou jazycích', () => {
    expect(licenseRows().find((row) => row.files === SOUND_ROW)?.license).toMatch(/CC0/);
    for (const dict of [cs, en]) expect(entryText(dict['phone.credits.body'])).toMatch(/CC0/);
  });

  it.each(SURFACES)('$name (cs i en) obsahují právě zdroje z tabulky', (surface) => {
    const result = { cs: mismatch(surface, 'cs'), en: mismatch(surface, 'en') };
    expect(result, `${surface.name}: ${JSON.stringify(result)}`).toEqual({
      cs: { missing: [], extra: [] },
      en: { missing: [], extra: [] },
    });
    for (const [lang, attribution] of [
      ['cs', '© přispěvatelé OpenStreetMap, ODbL'],
      ['en', '© OpenStreetMap contributors, ODbL'],
    ] as const) {
      const terrain = surfaceText(surface, lang).match(/terrain\.bin[^\n]*?\)/)?.[0];
      expect(terrain, lang).toMatch(/href="https:\/\/opendatacommons\.org\/licenses\/odbl\/1-0\/"[^>]*>ODbL 1\.0<\/a>/);
      expect(terrain, lang).toMatch(new RegExp(`href="https://www\\.openstreetmap\\.org/copyright"[^>]*>${attribution}</a>`));
    }
  });
});
