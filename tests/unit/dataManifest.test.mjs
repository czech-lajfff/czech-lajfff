import { preparedTest } from '../lib/preparedTest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixture = path.join(root, 'tests/fixtures/data-manifest');
const manifest = 'tools/data/data-raw.manifest.json';
const dem = 'dem/dmr5g_5514_-1_-2_0_0_5m.tif';
let cwd;
const local = (file) => path.join(cwd, file);
const run = (script, ...args) => spawnSync(process.execPath, [path.join(root, 'tools', script), ...args],
  { cwd, encoding: 'utf8', timeout: 5000 });
const cli = (...args) => run('data-manifest.mjs', ...args);
const snapshot = () => readFileSync(local(manifest), 'utf8');

beforeEach(() => {
  cwd = mkdtempSync(path.join(tmpdir(), 'pl-manifest-'));
  cpSync(fixture, local('data-raw'), { recursive: true, preserveTimestamps: true });
});

afterEach(() => rmSync(cwd, { force: true, recursive: true }));

it('zapíše seřazený, opakovatelný manifest včetně původu a následně ho ověří', () => {
  const demDate = new Date('2026-12-02T00:00:00Z');
  utimesSync(local(`data-raw/${dem}`), demDate, demDate);
  expect(cli('write').status).toBe(0);
  const first = snapshot();
  const { files, version } = JSON.parse(first);
  expect(version).toBe(1);
  expect(files.map((file) => file.path)).toEqual([dem, 'gtfs/stops.txt', 'neznamy.txt', 'osm-meta.json', 'osm.json']);
  const osm = readFileSync(local('data-raw/osm.json'));
  expect(files.at(-1)).toEqual({
    dateBasis: 'metadata', fetched: '2026-12-01T10:20:30.000Z', license: 'ODbL 1.0', path: 'osm.json',
    sha256: createHash('sha256').update(osm).digest('hex'), size: osm.length, source: 'OpenStreetMap přes Overpass API',
  });
  expect(files[0]).toMatchObject({ dateBasis: 'mtime', fetched: '2026-12-02', license: 'CC BY 4.0' });
  expect(files[1]).toMatchObject({ fetched: null, license: 'CC BY 4.0', source: expect.stringContaining('PID GTFS') });
  expect(files[2]).toMatchObject({ fetched: null, license: null, source: null });
  expect(cli('write').status).toBe(0);
  expect(snapshot()).toBe(first);
  expect(cli('check').status).toBe(0);
});

it('rozliší změnu stejné délky, chybějící a přebytečný soubor; manifest nepřepíše', () => {
  expect(cli('write').status).toBe(0);
  const first = snapshot();
  const osm = local('data-raw/osm.json');
  writeFileSync(osm, readFileSync(osm, 'utf8').replace('[]', '{}'));
  rmSync(local('data-raw/gtfs/stops.txt'));
  writeFileSync(local('data-raw/novy.txt'), '');
  const checked = cli('check');
  expect(checked.status).toBe(1);
  expect(checked.stderr).toContain('Změněn (SHA-256): "osm.json"');
  expect(checked.stderr).toContain('Chybí: "gtfs/stops.txt"');
  expect(checked.stderr).toContain('Přebývá: "novy.txt"');
  expect(snapshot()).toBe(first);
});

preparedTest('kontrola před stavbou světa běží jen na vyžádání a zastaví stavbu při změně', 2, function* () {
  expect(cli('write').status).toBe(0);
  const args = ['--surfaces=', '--out=out', '--bbox=50.085,14.408,50.089,14.418'];
  const accepted = run('build-world.mjs', ...args, '--check-manifest');
  expect(accepted.status, accepted.stderr).toBe(0);
  yield;
  writeFileSync(local('data-raw/jiny.txt'), 'neověřený vstup');
  const blocked = run('build-world.mjs', '--out=jiny-vystup', '--check-manifest');
  expect(blocked.stderr).toContain('Přebývá: "jiny.txt"');
  expect(blocked.status).toBe(1);
  expect(readdirSync(cwd)).not.toContain('jiny-vystup');
  yield;
  expect(run('build-world.mjs', ...args).status).toBe(0);
});

it('po úspěšném fetchi zapíše manifest jen na vyžádání', () => {
  const mock = path.join(root, 'tests/fixtures/pipeline/overpass-retry.mjs');
  const fetcher = ['fetch-osm.mjs', '50', '14', '51', '15', '--grid=1'];
  const download = spawnSync(process.execPath, ['--import', mock, path.join(root, 'tools', fetcher[0]), ...fetcher.slice(1)],
    { cwd, encoding: 'utf8', timeout: 20_000 });
  expect(download.status, download.stderr).toBe(0);
  expect(cli('check').stderr).toContain('ENOENT');
  // Již stažená dlaždice se při opakovaném fetchi přečte z cache, bez sítě.
  const cached = spawnSync(process.execPath, ['--import', path.join(root, 'tests/fixtures/pipeline/no-fetch.mjs'), path.join(root, 'tools', fetcher[0]),
    ...fetcher.slice(1), '--write-manifest'], { cwd, encoding: 'utf8', timeout: 2500 });
  expect(cached.status, cached.stderr).toBe(0);
  expect(cli('check').status).toBe(0);
}, 25_000);
