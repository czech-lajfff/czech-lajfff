// Exportované cesty, meze a mezipaměť downloaderu okolí (tools/fetch-region.mjs) bez sítě a data-raw.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

type FetchRegionModule = {
  demFile: (lat: number) => string;
  WC_FILE: string;
  AIRPORT_BBOX: number[];
  cacheFile: (file: string, query: string) => string;
};

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
let mod: FetchRegionModule;

beforeAll(async () => {
  const saved = process.argv.slice();
  for (let i = process.argv.length - 1; i >= 2; i--) {
    if (process.argv[i].startsWith('--only=')) process.argv.splice(i, 1);
  }
  process.argv.push('--only=none');
  try {
    // @ts-expect-error — sdílený JS modul pipeline
    const loaded = await import('../../tools/fetch-region.mjs') as FetchRegionModule;
    mod = loaded;
  } finally {
    process.argv.splice(0, process.argv.length, ...saved);
  }
});

describe('fetch-region: exportované cesty a meze', () => {
  it('demFile skládá absolutní cestu k dlaždici Copernicus DEM v data-raw/dem', () => {
    expect(mod.demFile(49)).toBe(path.join(ROOT, 'data-raw/dem/Copernicus_DSM_COG_10_N49_00_E014_00_DEM.tif'));
    expect(path.isAbsolute(mod.demFile(49))).toBe(true);
    expect(path.dirname(mod.demFile(49))).toBe(path.join(ROOT, 'data-raw/dem'));
  });

  it('demFile rozliší rovnoběžky a jméno dlaždice nese N<lat>_00_E014_00', () => {
    const n49 = mod.demFile(49);
    const n50 = mod.demFile(50);
    expect(n50).toBe(path.join(ROOT, 'data-raw/dem/Copernicus_DSM_COG_10_N50_00_E014_00_DEM.tif'));
    expect(n50).not.toBe(n49);
    expect(path.basename(mod.demFile(51))).toBe('Copernicus_DSM_COG_10_N51_00_E014_00_DEM.tif');
  });

  it('WC_FILE míří na binární výřez worldcover v data-raw/region', () => {
    expect(mod.WC_FILE).toBe(path.join(ROOT, 'data-raw/region/worldcover.bin'));
    expect(path.isAbsolute(mod.WC_FILE)).toBe(true);
    expect(mod.WC_FILE).not.toBe(mod.demFile(49));
  });

  it('AIRPORT_BBOX je uspořádaný obdélník [jih, západ, sever, východ] kolem letiště', () => {
    expect(mod.AIRPORT_BBOX).toEqual([50.075, 14.19, 50.13, 14.32]);
    const [south, west, north, east] = mod.AIRPORT_BBOX;
    expect(everyFinite(mod.AIRPORT_BBOX)).toBe(true);
    expect(south).toBeLessThan(north);
    expect(west).toBeLessThan(east);
    expect(50.1035).toBeGreaterThan(south);
    expect(50.1035).toBeLessThan(north);
    expect(14.255).toBeGreaterThan(west);
    expect(14.255).toBeLessThan(east);
  });

  it('modul se při --only=none naimportuje bez stažení a exportuje jen tyto čtyři položky', () => {
    expect(Object.keys(mod).sort()).toEqual(['AIRPORT_BBOX', 'WC_FILE', 'cacheFile', 'demFile']);
  });

  it('cacheFile zahrne do názvu otisk dotazu, takže změna dotazu vyvolá nové stažení', () => {
    const base = '/tmp/data-raw/region/osm/lines_0_0.json';
    const a = mod.cacheFile(base, 'dotaz A');
    const b = mod.cacheFile(base, 'dotaz B');
    expect(a).toMatch(/lines_0_0_[0-9a-f]{64}\.json$/);
    expect(a).not.toBe(b);
    expect(mod.cacheFile(base, 'dotaz A')).toBe(a);
    expect(b).toMatch(/lines_0_0_[0-9a-f]{64}\.json$/);
  });
});

describe('fetch-region offline nad fixtures/region', () => {
  const fixture = path.join(ROOT, 'tests/fixtures/region/region/osm-region.json');
  const noFetch = path.join(ROOT, 'tests/fixtures/pipeline/no-fetch.mjs');

  function prepareRegion(tmp: string) {
    // Minimální kopie kořene: skript počítá data-raw vedle svého tools/.
    mkdirSync(path.join(tmp, 'tools/lib'), { recursive: true });
    for (const file of ['fetch-region.mjs', 'data-manifest.mjs', 'lib/overpass.mjs', 'lib/region.mjs', 'lib/proj.mjs']) {
      cpSync(path.join(ROOT, 'tools', file), path.join(tmp, 'tools', file));
    }
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');
    return path.join(tmp, 'tools/fetch-region.mjs');
  }

  it('bez mezipaměti DEM skončí na chybějícím fetch při prvním pokusu o stažení', () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-region-dem-'));
    try {
      const script = prepareRegion(tmp);
      // I kdyby se odebrání fetch porouchalo, místo sítě zůstane místní náhrada.
      const mock = path.join(ROOT, 'tests/fixtures/pipeline/overpass-retry.mjs');
      const run = spawnSync(process.execPath, ['--import', mock, '--import', noFetch, script, '--only=dem'],
        { cwd: tmp, encoding: 'utf8' });
      expect(run.status).toBe(1);
      expect(run.stdout).toContain('[dem] ');
      expect(run.stderr).toContain('ReferenceError: fetch is not defined');
      expect(readdirSync(path.join(tmp, 'data-raw/dem'))).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('uloží odpovědi pod otisk dotazu a druhé spuštění je přečte bez sítě', () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-region-fetch-'));
    try {
      const script = prepareRegion(tmp);
      const callsFile = path.join(tmp, 'calls.txt');
      const mock = path.join(tmp, 'mock-region.mjs');
      writeFileSync(mock, `import { appendFileSync, readFileSync } from 'node:fs';
const fixture = ${JSON.stringify(fixture)};
const timer = globalThis.setTimeout;
globalThis.setTimeout = (fn, delay, ...args) => timer(fn, delay < 200_000 ? 0 : delay, ...args);
globalThis.fetch = async () => {
  appendFileSync(${JSON.stringify(callsFile)}, 'x');
  return Response.json(JSON.parse(readFileSync(fixture, 'utf8')));
};
`);
      const first = spawnSync(process.execPath, ['--import', mock, script, '--only=osm'], {
        cwd: tmp, encoding: 'utf8', timeout: 20_000,
      });
      expect(first.status, first.stderr || first.stdout).toBe(0);
      const calls = readFileSync(callsFile, 'utf8');
      expect(calls).toHaveLength(10); // 3 × 3 dílů okolí + areál letiště
      const out = path.join(tmp, 'data-raw/region/osm-region.json');
      const elements = (JSON.parse(readFileSync(out, 'utf8')) as { elements: { type: string; id: number }[] }).elements;
      expect(elements).toHaveLength(17);
      expect(elements.map((e) => `${e.type}/${e.id}`)).toEqual([
        'relation/949871',
        'way/10', 'way/11', 'way/12', 'way/13', 'way/14', 'way/15', 'way/20', 'way/21', 'way/22', 'way/23', 'way/24', 'way/25',
        'way/4052652', 'way/90078438', 'way/1417483969', 'way/1422086351',
      ]);
      const osmCache = path.join(tmp, 'data-raw/region/osm');
      const cached = readdirSync(osmCache).sort();
      expect(cached).toHaveLength(10);
      expect(cached.every((name) => /_[0-9a-f]{64}\.json$/.test(name)), cached.join(', ')).toBe(true);

      // Druhý běh bez sítě (Node nesmí mít fetch) musí vyjít z mezipaměti a dát stejný výstup.
      const before = readFileSync(out, 'utf8');
      const second = spawnSync(process.execPath, ['--import', noFetch, script, '--only=osm'], {
        cwd: tmp, encoding: 'utf8', timeout: 20_000,
      });
      expect(second.status, second.stderr || second.stdout).toBe(0);
      expect(readFileSync(callsFile, 'utf8')).toBe(calls);
      expect(readFileSync(out, 'utf8')).toBe(before);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('změna dotazu neznovupoužije starou mezipaměť (ověřeno na fixtures)', () => {
    const fixture = JSON.parse(readFileSync(fixturePath(), 'utf8')) as { elements: { type: string; id: number }[] };
    expect(fixture.elements.length).toBeGreaterThan(0);
    const old = mod.cacheFile(path.join(ROOT, 'data-raw/region/osm/lines_0_0.json'), 'out body;');
    const changed = mod.cacheFile(path.join(ROOT, 'data-raw/region/osm/lines_0_0.json'), 'out geom qt;');
    expect(old).not.toBe(changed);
  });
});

function fixturePath() {
  return path.join(ROOT, 'tests/fixtures/region/region/osm-region.json');
}

const everyFinite = (values: number[]): boolean => values.every((v) => Number.isFinite(v));
