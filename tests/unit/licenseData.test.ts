// Licence dat a cizího kódu (#1222): každý soubor public/data má řádek v licenčním přehledu,
// titulky ve hře a na webu odpovídají zdrojům, ODbL data jsou odkazovaná ke stažení a přímé
// závislosti, písmo a textury mají vlastní licenční soubor.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cs, en } from '../../src/i18n/dict';
import { bundledPackages, generateThirdPartyLicenses } from '../../tools/third-party-notices.mjs';
import { MISSION_ENTRANCES } from '../../src/missions/entranceAccess';
import { HOLESOVICE_WASTE_ACCESS } from '../../src/activities/holesoviceWaste';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DATA = path.join(ROOT, 'public/data');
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

/** cesty nebo jednoduché vzory relativně k public/data z prvního sloupce licence */
function publicPatterns(filesCell: string): string[] {
  return [...filesCell.matchAll(/`([^`]+)`/g)].flatMap(([, raw]) => {
    let token = raw;
    if (token.startsWith('public/data/')) token = token.slice('public/data/'.length);
    if (token.startsWith('src/') || token.startsWith('tools/') || token.startsWith('data-raw/')
        || token.startsWith('docs/') || token.startsWith('tests/') || token.startsWith('http')) return [];
    if (!token.includes('*') && !/\.(?:bin|json|png|webp|md)$/.test(token)) return [];
    return [token];
  });
}

function globPattern(glob: string): RegExp {
  const escaped = glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${escaped}$`);
}

function publicFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix + entry.name;
    return entry.isDirectory() ? publicFiles(path.join(dir, entry.name), rel + '/') : [rel];
  });
}

/** Oba přehledy popisují samy sebe. */
const REGISTERS = ['data/LICENSE-DATA.md', 'THIRD_PARTY_LICENSES.md'];

/**
 * Soubory mimo public/data doložené v některém přehledu: jméno nebo vzor složky v `…`, případně odkaz.
 * Cesty jsou relativní k public/; hvězdička nepřekročí složku, takže nová podsložka potřebuje vlastní zápis.
 */
function publicRecords(): string[] {
  const tokens = (text: string, prefix: string) => [...text.matchAll(/`([^`\s]+)`|\]\(([^)#?\s]+)\)/g)]
    .map(([, code, link]) => code ?? link).filter((token) => token.startsWith(prefix) && /\.[a-z0-9]+$/.test(token))
    .map((token) => token.slice(prefix.length));
  const data = read('public/data/LICENSE-DATA.md').split(/\n## Podklady/)[0];
  return [...new Set([
    ...tokens(data, '../').filter((token) => !token.startsWith('../')),
    ...tokens(read('public/THIRD_PARTY_LICENSES.md'), './'),
  ])];
}

function withoutRecord(files: string[], records: string[]): string[] {
  const patterns = records.map((record) => new RegExp(globPattern(record).source.replaceAll('.*', '[^/]*')));
  return files.filter((file) => !REGISTERS.includes(file) && !patterns.some((pattern) => pattern.test(file)));
}

function entryText(value: unknown): string {
  return typeof value === 'string' ? value : Object.values(value as Record<string, string>).join('\n');
}

describe('licenční přehled public/data/LICENSE-DATA.md', () => {
  it('pokrývá každý distribuovaný soubor a žádný řádek neodkazuje na neexistující vzor', () => {
    const patterns = licenseRows().flatMap((row) => publicPatterns(row.files));
    const files = publicFiles(DATA);
    expect(files).toContain('LICENSE-DATA.md');
    const unmatched = files.filter((file) => !patterns.some((p) => globPattern(p).test(file)));
    expect(unmatched, 'soubory v public/data bez řádku v LICENSE-DATA.md').toEqual([]);
    const unused = patterns.filter((p) => !files.some((file) => globPattern(p).test(file)));
    expect(unused, 'vzory v LICENSE-DATA.md bez souboru').toEqual([]);
    expect(files.length).toBeGreaterThan(500);
  });

  it('každý soubor v public/ mimo data má zápis v LICENSE-DATA.md nebo THIRD_PARTY_LICENSES.md', () => {
    const files = publicFiles(path.join(ROOT, 'public')).filter((file) => !file.startsWith('data/'));
    expect(files.length).toBeGreaterThan(50);
    const records = publicRecords();
    expect(withoutRecord(files, records), 'soubory v public/ bez licenčního zápisu').toEqual([]);
    const unused = records.filter((record) => !record.startsWith('data/') && withoutRecord(files, [record]).length === withoutRecord(files, []).length);
    expect(unused, 'licenční zápisy bez souboru').toEqual([]);
    // nezapsaný soubor musí test shodit i vedle zapsaných složek
    const invented = ['vymysl.webp', 'fonts/vymysl.woff2', 'textures/vymysl.webp', 'textures/ultra/vymysl.png', 'people-ultra/nova/vymysl.glb', 'zvuky/vymysl.ogg'];
    expect(withoutRecord([...files, ...invented], records)).toEqual(invented);
  });

  it('každý datový řádek uvádí zdroj, licenci a úpravy a odkazy na vstupní soubory v repozitáři existují', () => {
    const rows = licenseRows();
    expect(rows.length).toBeGreaterThan(25);
    for (const row of rows) {
      expect(row.source.trim(), row.files).not.toBe('');
      expect(row.license.trim(), row.files).not.toBe('');
      expect(row.updates.trim(), row.files).not.toBe('');
    }
    const sourceFiles = rows.flatMap((row) => [...row.files.matchAll(/`([^`]+)`/g)].map(([, t]) => t))
      .filter((token) => (token.startsWith('src/') || token.startsWith('tools/data/')) && !token.includes('*'));
    for (const file of sourceFiles) expect(existsSync(path.join(ROOT, file)), file).toBe(true);
  });

  it('dva doložené podklady z ověření (#551 a #560) mají vlastní řádek a odkaz na dokumentaci', () => {
    const text = read('public/data/LICENSE-DATA.md');
    const verification = text.split('## Podklady použité jen k ověření')[1] ?? '';
    const row551 = verification.split('\n').find((line) => line.startsWith('| Mapa přístupnosti (#551)'));
    const row560 = verification.split('\n').find((line) => line.startsWith('| Stanoviště tříděného odpadu (#560)'));
    expect(row551, 'řádek #551').toContain('https://www.mapapristupnosti.cz/');
    expect(row551).toContain('https://mobilita.praha13.cz/');
    expect(row560, 'řádek #560').toContain('https://mp.iprpraha.cz/arcgis/rest/services/Hosted/ZPK_CUR_ZPK_O_KONT_TOSTAN_B/FeatureServer/0');
    expect(row560).toContain('[podrobnosti](../../docs/WASTE-SITES.md)');
    for (const file of [
      'docs/visuals/mission-entrances.md', 'src/missions/entranceAccess.ts',
      'docs/WASTE-SITES.md', 'src/activities/wasteSites.json', 'docs/waste-maintenance-targets.json',
    ]) expect(existsSync(path.join(ROOT, file)), file).toBe(true);
    expect(read('docs/WASTE-SITES.md')).toContain('waste-maintenance-targets.json');
    expect(read('docs/visuals/mission-entrances.md')).toContain('src/missions/entranceAccess.ts');
  });

  it('dokumenty #551 a #560 odkazují na existující vstupy a konkrétní OSM objekty', () => {
    const license = read('public/data/LICENSE-DATA.md');
    const entranceRow = license.split('\n').find((line) => line.startsWith('| `src/missions/entranceAccess.ts`'));
    expect(entranceRow, 'řádek vstupů mise').toContain('[Doklady k jednotlivým vstupům](../../docs/visuals/mission-entrances.md)');

    for (const file of ['docs/visuals/mission-entrances.md', 'docs/WASTE-SITES.md']) {
      const links = [...read(file).matchAll(/\]\(([^)\s]+)\)/g)]
        .map(([, href]) => href)
        .filter((href) => !/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(href));
      expect(links.length, file).toBeGreaterThan(0);
      for (const href of links) {
        const target = path.resolve(ROOT, path.dirname(file), decodeURIComponent(href.split('#')[0]));
        expect(existsSync(target), `${file}: ${href}`).toBe(true);
      }
    }

    const osmIds = (text: string, kind: 'node' | 'way') => new Set(
      [...text.matchAll(new RegExp(`https://www\\.openstreetmap\\.org/${kind}/(\\d+)(?!\\d)`, 'g'))].map(([, id]) => id),
    );
    const entrances = read('docs/visuals/mission-entrances.md');
    expect(osmIds(entrances, 'node')).toEqual(new Set(MISSION_ENTRANCES.map((entry) => String(entry.osm))));
    expect(osmIds(entrances, 'way')).toEqual(new Set(['1232144099', '28703289', '379512802']));
    const waste = read('docs/WASTE-SITES.md');
    const targets = JSON.parse(read('docs/waste-maintenance-targets.json')) as {
      targets: { points: { osmWay: number }[] }[];
    };
    const ways = new Set([
      ...HOLESOVICE_WASTE_ACCESS.flatMap((entry) => entry.way === undefined ? [] : [String(entry.way)]),
      ...targets.targets.flatMap((target) => target.points.map((point) => String(point.osmWay))),
    ]);
    expect(ways.size).toBeGreaterThanOrEqual(3);
    expect(osmIds(waste, 'way')).toEqual(ways);
    expect(osmIds(waste, 'node')).toEqual(new Set(['2321031860', '2321031858', '5398029466']));
  });

  it('odděluje licence MHD po souborech: transit.json je PID GTFS, OSM jen v transit-osm.json', () => {
    const rows = licenseRows();
    const row = (file: string) => rows.find((r) => publicPatterns(r.files).includes(file));
    expect(row('transit.json')?.source).toMatch(/PID GTFS/);
    expect(row('transit.json')?.license).toMatch(/CC BY 4\.0/);
    expect(row('transit-osm.json')?.source).toMatch(/OpenStreetMap/);
    expect(row('transit-osm.json')?.license).toMatch(/ODbL/);
    expect(row('transit-ferries.json')?.source).toMatch(/ROPID|PID/);

    const base = JSON.parse(read('public/data/transit.json'));
    const osm = JSON.parse(read('public/data/transit-osm.json'));
    const ferries = JSON.parse(read('public/data/transit-ferries.json'));
    for (const route of base.routes) {
      expect(route, `route ${route.id}`).not.toHaveProperty('synthetic');
      expect(route, `route ${route.id}`).not.toHaveProperty('season');
      expect(route, `route ${route.id}`).not.toHaveProperty('hours');
      expect(route, `route ${route.id}`).not.toHaveProperty('pierNames');
      for (const variant of route.variants) {
        expect(variant, `${route.id}/${variant.dir}`).not.toHaveProperty('railOff');
        expect(variant, `${route.id}/${variant.dir}`).not.toHaveProperty('tunnels');
      }
    }
    expect(osm).toMatchObject({ rail: expect.any(Array), metro: expect.any(Array), ferries: expect.any(Array) });
    expect(osm.rail.some((r: { railOff?: number[]; tunnels?: number[][] }) => r.railOff || r.tunnels)).toBe(true);
    expect(osm.ferries.some((f: { id: string }) => f.id === 'F-P5')).toBe(true);
    expect(ferries.routes.some((r: { id: string; hours?: unknown }) => r.id === 'F-P5' && r.hours)).toBe(true);
  });
});

const creditKeys = [
  'ui.credits', 'ui.outdoorFitnessCredits', 'phone.credits.body', 'phone.weather.source',
  'flood.attribution', 'map.attribution', 'map.attributionRoofs', 'map.attributionIpr3d', 'map.attributionRegion',
] as const;

function creditText(lang: 'cs' | 'en'): string {
  const dict = lang === 'cs' ? cs : en;
  return creditKeys.map((key) => entryText(dict[key])).join('\n');
}

/** zdrojové jméno v tabulce LICENSE-DATA.md -> jak se musí objevit v titulcích */
const providerRules: { name: string; row: RegExp; credit: RegExp | Record<'cs' | 'en', RegExp> }[] = [
  { name: 'OpenStreetMap', row: /OpenStreetMap|\bOSM\b/, credit: /OpenStreetMap|OSM/ },
  { name: 'ROPID / PID', row: /\bPID\b|ROPID/, credit: /ROPID|PID/ },
  { name: 'ČÚZK', row: /ČÚZK/, credit: /ČÚZK/ },
  { name: 'RÚIAN', row: /RÚIAN/, credit: /RÚIAN/ },
  { name: 'Diego Delso', row: /Diego Delso/, credit: /Diego Delso .*CC BY-SA 4\.0/ },
  { name: 'IPR Praha', row: /IPR Praha/, credit: /IPR Praha/ },
  { name: 'Prague City Tourism', row: /Prague City Tourism/, credit: /Prague City Tourism/ },
  { name: 'Praha 7', row: /Praha 7|Prahy 7/, credit: /praha7\.cz/ },
  { name: 'Praha 2', row: /Praha 2|Prahy 2/, credit: /praha2\.cz/ },
  { name: 'Sportengo', row: /Sportengo/, credit: /sportengo\.cz/ },
  { name: 'Copernicus', row: /Copernicus/, credit: /Copernicus/ },
  { name: 'ESA WorldCover', row: /ESA WorldCover|WorldCover/, credit: /WorldCover/ },
  { name: 'Open-Meteo', row: /Open-Meteo/, credit: /Open-Meteo/ },
  { name: 'nahrávky CC0', row: /Designer's Choice/, credit: /Nicholas A\. Judy.*CC0/ },
  { name: 'Úřad pro civilní letectví', row: /Úřadu pro civilní letectví/, credit: { cs: /Úřadu pro civilní letectví/, en: /Czech Civil Aviation Authority/ } },
  { name: 'ČHMÚ', row: /ČHMÚ/, credit: { cs: /ČHMÚ/, en: /Czech Hydrometeorological Institute/ } },
];

function relativeDataLinks(text: string): string[] {
  return [
    ...[...text.matchAll(/href="(\.\/data\/[^"#?]+)"/g)].map(([, href]) => href),
    ...[...text.matchAll(/\]\((\.\/data\/[^)#?]*)\)/g)].map(([, href]) => href),
  ];
}

describe('titulky ve hře a stažení odvozených dat ODbL', () => {
  it('každý distribuovaný řádek LICENSE-DATA.md má doloženou atribuci v titulcích cs i en', () => {
    const rows = licenseRows().filter((row) => row.files !== '`LICENSE-DATA.md`');
    expect(rows).toHaveLength(105); // celá tabulka distribuovaných dat (bez řádku samotného přehledu)
    const corpus = { cs: creditText('cs'), en: creditText('en') };
    const used = new Set<string>();
    for (const row of rows) {
      const source = `${row.source}\n${row.license}`;
      const matched = providerRules.filter((rule) => rule.row.test(source));
      expect(matched.length, `řádek bez mapování zdroje: ${row.files}`).toBeGreaterThan(0);
      for (const rule of matched) {
        used.add(rule.name);
        const csExpected = rule.credit instanceof RegExp ? rule.credit : rule.credit.cs;
        expect(corpus.cs, `${rule.name} (cs): ${row.files}`).toMatch(csExpected);
        const enExpected = rule.credit instanceof RegExp ? rule.credit : rule.credit.en;
        expect(corpus.en, `${rule.name} (en): ${row.files}`).toMatch(enExpected);
      }
    }
    expect(used.size).toBe(providerRules.length);
    expect(read('public/data/LICENSE-DATA.md')).toContain('nekomerční použití');
  });

  it('autoři nahrávek CC BY jsou v přehledu i v titulcích cs a en', () => {
    const sources = JSON.parse(read('tools/audio/sources-nature.json')) as { author: string; licence: string; sha256?: string }[];
    const license = read('public/data/LICENSE-DATA.md');
    for (const s of sources) {
      expect(['CC0 1.0', 'CC BY 3.0', 'CC BY 4.0']).toContain(s.licence);
      expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
      if (!s.licence.startsWith('CC BY')) continue;
      expect(license).toContain(`${s.author}, [${s.licence}]`);
      for (const lang of ['cs', 'en'] as const) expect(creditText(lang), `${s.author} (${lang})`).toContain(s.author);
    }
  });

  it('telefonní titulky cs i en uvádějí zdroje modelů a textur s licencí', () => {
    const license = read('public/data/LICENSE-DATA.md');
    for (const name of ['MakeHuman', 'Poly Haven', 'ambientCG', 'The Cleveland Museum of Art', 'Statens Museum for Kunst']) {
      expect(license, name).toContain(name);
      for (const [lang, dict] of [['cs', cs], ['en', en]] as const) {
        const line = entryText(dict['phone.credits.body']).split('<br>').find((part) => part.includes(name));
        expect(line, `${name} (${lang})`).toContain('CC0 1.0');
      }
    }
  });

  it('telefonní titulky cs i en mají relativní odkaz na ./data/LICENSE-DATA.md, který v public/ existuje', () => {
    for (const [lang, dict] of [['cs', cs], ['en', en]] as const) {
      const body = entryText(dict['phone.credits.body']);
      expect(relativeDataLinks(body), lang).toContain('./data/LICENSE-DATA.md');
      expect(body, lang).not.toContain('github.com/czech-lajfff/czech-lajfff');
      for (const href of relativeDataLinks(body)) {
        const target = path.join(ROOT, 'public', href.replace(/^\.\//, ''));
        expect(existsSync(target), `${lang}: ${href}`).toBe(true);
        expect(statSync(target).isFile(), `${lang}: ${href}`).toBe(true);
      }
    }
    // Statický titulek načítací obrazovky zůstává bez textových zásahů a bez odkazu do soukromého repozitáře.
    const html = read('index.html');
    expect(html).not.toContain('github.com/czech-lajfff/czech-lajfff');
    for (const token of ['OpenStreetMap', 'ROPID', 'ČÚZK', 'Copernicus', 'WorldCover']) expect(html).toContain(token);
  });

  it('LICENSE-DATA.md nabízí relativní odkazy na skutečné soubory odvozené databáze a její manifest', () => {
    const license = read('public/data/LICENSE-DATA.md');
    expect(license).toMatch(/ODbL 1\.0/);
    const section = license.split('## Stažení odvozené databáze')[1]?.split(/\n## /)[0] ?? '';
    const links = [...section.matchAll(/\]\((\.\/[^)#?]+)\)/g)].map(([, href]) => href);
    expect(links.length).toBeGreaterThan(5);
    expect(links).toContain('./world/index.json');
    expect(links).toContain('./world/base.bin');
    expect(links).toContain('./world/lod.bin');
    expect(links).toContain('./roads.bin');
    for (const href of links) {
      const target = path.join(DATA, href.replace(/^\.\//, ''));
      expect(existsSync(target), `LICENSE-DATA.md: ${href}`).toBe(true);
      expect(statSync(target).isFile(), `LICENSE-DATA.md: ${href}`).toBe(true);
    }
  });

  it('nabízí celý terrain.bin pod ODbL 1.0 a u okolí uvádí zdroj letiště', () => {
    const license = read('public/data/LICENSE-DATA.md');
    const downloads = license.split('## Stažení odvozené databáze')[1]?.split('\nOstatní vydané soubory')[0];
    const rows = licenseRows();
    expect(downloads).toContain('[terrain.bin](./terrain.bin)');
    expect(downloads).not.toContain('./region/terrain.bin');
    const detailed = rows.find((row) => row.files === '`terrain.bin`')?.license;
    expect(detailed).toContain('Celý soubor je dostupný také pod **[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)**');
    expect(detailed).toContain('[© přispěvatelé OpenStreetMap, ODbL](https://www.openstreetmap.org/copyright)');
    const regional = rows.find((row) => row.files === '`region/terrain.bin`')?.license;
    expect(regional).toContain('Obrys letiště z OSM je pod ODbL 1.0');
    expect(regional).not.toContain('Celý soubor');
  });

  it('místní kontrola: relativní odkazy míří na existující soubory v public/, které Vite kopíruje do dist (neověřuje veřejné servírování)', () => {
    expect(existsSync(path.join(DATA, 'LICENSE-DATA.md'))).toBe(true);
    expect(existsSync(path.join(DATA, 'world/index.json'))).toBe(true);
    const noticeLinks = relativeDataLinks(read('public/THIRD_PARTY_LICENSES.md'));
    expect(noticeLinks).toContain('./data/LICENSE-DATA.md');
    expect(noticeLinks).toContain('./data/');
    for (const href of noticeLinks) {
      const target = path.join(ROOT, 'public', href.replace(/^\.\//, ''));
      expect(existsSync(target), href).toBe(true);
      expect(statSync(target)[href.endsWith('/') ? 'isDirectory' : 'isFile'](), href).toBe(true);
    }
    // Vite ve výchozím nastavení kopíruje public/ do dist/ (ověřeno i buildem v commitu).
    // Anonymní stažení z nasazené hry ověřuje až samostatný skript po nasazení:
    // node tests/offline/license-public.mjs https://<host>/<base>/
    expect(existsSync(path.join(ROOT, 'tests/offline/license-public.mjs'))).toBe(true);
  });
});

describe('licence závislostí, písma a textur', () => {
  it('public/THIRD_PARTY_LICENSES.md odpovídá skriptu a obsahuje jen knihovny zabalené do běhového buildu', () => {
    const notices = read('public/THIRD_PARTY_LICENSES.md');
    expect(notices).toBe(generateThirdPartyLicenses(ROOT));
    const packages = bundledPackages(ROOT);
    expect(packages.map((p: { name: string }) => p.name)).toEqual([
      '@dimforge/rapier3d-compat', 'earcut', 'polygon-clipping', 'robust-predicates', 'splaytree', 'three',
    ]);
    expect(packages.map((p: { name: string; version: string }) => `${p.name}@${p.version}`)).toEqual([
      '@dimforge/rapier3d-compat@0.21.0', 'earcut@3.0.1', 'polygon-clipping@0.15.7', 'robust-predicates@3.0.3',
      'splaytree@3.1.2', 'three@0.188.0',
    ]);
    // skutečné autorské doložky a texty licencí
    expect(notices).toContain('Copyright 2020 Dimforge EURL');
    expect(notices).toContain('Apache License');
    expect(notices).toContain('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');
    expect(notices).toContain('limitations under the License.');
    expect(notices).toContain('Copyright © 2010-2026 three.js authors');
    expect(notices).toContain('Copyright (c) 2024, Mapbox');
    expect(notices).toContain('Copyright (c) 2018 Mike Fogel <mike@fogel.ca>');
    expect(notices).toContain('Copyright (c) 2016 Alexander Milevski <info@w8r.name>');
    expect(notices).toContain('Copyright (c) 2019 Alexander Milevski <info@w8r.name>');
    expect(notices).toContain('This is free and unencumbered software released into the public domain.');
    // vývojové nástroje se do hry nezabalují
    for (const dev of ['typescript', 'vite', 'vitest', '@playwright/test', 'geotiff']) {
      expect(notices).not.toContain(`\`${dev}\``);
    }
  });

  it('generátor používá skutečné licence z node_modules včetně plného Apache-2.0 pro Rapier', () => {
    const rapier = bundledPackages(ROOT).find((p: { name: string }) => p.name === '@dimforge/rapier3d-compat');
    expect(rapier?.license).toBe('Apache-2.0');
    expect(rapier?.licenseText).toContain('Apache License\n                           Version 2.0, January 2004');
    expect(rapier?.licenseText).toContain('Copyright 2020 Dimforge EURL');
    expect(rapier?.licenseText).toContain('END OF TERMS AND CONDITIONS');
    expect(rapier?.notices).toEqual([]); // balíček nemá NOTICE
    for (const pkg of bundledPackages(ROOT) as { name: string; licenseText: string }[]) {
      expect(pkg.licenseText.length, pkg.name).toBeGreaterThan(200);
    }
  });

  it('písmo má přiložený text OFL v public/ a textury mají doložený původ CC0', () => {
    const ofl = read('public/fonts/prague-plaque-OFL.txt');
    expect(ofl).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(ofl).toContain('Lato');
    expect(existsSync(path.join(ROOT, 'public/fonts/prague-plaque-bold.woff2'))).toBe(true);
    expect(read('public/fonts/signika-OFL.txt')).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(read('public/data/LICENSE-DATA.md')).toContain('../fonts/signika-OFL.txt');
    expect(existsSync(path.join(ROOT, 'src/ui/fonts/signika-ui.woff2'))).toBe(true);
    expect(existsSync(path.join(ROOT, 'public/textures/surface-atlas.webp'))).toBe(true);
    expect(read('docs/TEXTURY.md')).toMatch(/CC0 1\.0/);
    expect(existsSync(path.join(ROOT, 'LICENSE'))).toBe(true);
    expect(read('LICENSE')).toContain('MIT License');
  });
});
