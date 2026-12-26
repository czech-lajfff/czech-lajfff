import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { checkedTile } from '../../tools/lib/checkedTile.mjs';

const noFetch = path.resolve('tests/fixtures/pipeline/no-fetch.mjs');
const tile = { tx: -2, tz: 3, areas: [], buildings: [], roads: [], pois: [], trees: [], rails: [] };
it('ověří rozsah indexů dlaždice, počty prstenců a celistvost záznamů', () => {
  expect(() => checkedTile({ ...tile, tx: -32768, tz: 32767 })).not.toThrow();
  expect(() => checkedTile({ ...tile, tx: 32768 })).toThrow(/Dlaždice.*tx: 32768/);
  expect(() => checkedTile({ ...tile, furn: [0, 0, 256, 0] })).toThrow(/index druhu mobiliáře/);
  const area = { k: 'park', id: 8, p: [], holes: Array(254).fill([]) };
  expect(() => checkedTile({ ...tile, areas: [area] })).not.toThrow();
  area.holes.push([]);
  expect(() => checkedTile({ ...tile, areas: [area] })).toThrow(/areas #8: počet prstenců: 256/);
  expect(() => checkedTile({ ...tile, furn: [1] })).toThrow(/furn: počet záznamů/);
});

it('opakuje částečnou odpověď, použije jen cache pro přesný dotaz', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'pl-overpass-'));
  const mock = path.resolve('tests/fixtures/pipeline/overpass-retry.mjs');
  const script = path.resolve('tools/fetch-osm.mjs');
  const args = [script, '50', '14', '51', '15', '--grid=1'];
  try {
    execFileSync(process.execPath, ['--import', mock, ...args], { cwd, stdio: 'pipe' });
    const [file] = readdirSync(path.join(cwd, 'data-raw/tiles'));
    const read = () => JSON.parse(readFileSync(path.join(cwd, 'data-raw/osm.json')));
    expect(read().elements.map((e) => e.id)).toEqual([2]);
    expect(file).toMatch(/_[0-9a-f]{64}\.json$/);
    execFileSync(process.execPath, ['--import', noFetch, ...args], { cwd, timeout: 2000, stdio: 'pipe' });
    expect(read().elements.map((e) => e.id)).toEqual([2]);
    // Stejný prefix výřezu zaokrouhlený na tři místa, jiný skutečný dotaz.
    args[1] = '50.0001';
    execFileSync(process.execPath, ['--import', mock, ...args], { cwd, stdio: 'pipe' });
    expect(readdirSync(path.join(cwd, 'data-raw/tiles'))).toHaveLength(2);
  } finally { rmSync(cwd, { force: true, recursive: true }); }
});

it('bez místní dlaždice ČÚZK nepřechází na jiný zdroj', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'pl-dem-'));
  try {
    // Nestandardní výřez, aby test fungoval i vedle skutečné cache Prahy.
    expect(() => execFileSync(process.execPath, ['--import', noFetch, path.resolve('tools/build-terrain.mjs'),
      '--bbox=49,14,49.001,14.001', '--out=' + cwd], { cwd, stdio: 'pipe' })).toThrow(/Chybí dlaždice ČÚZK DMR 5G/);
    expect(readdirSync(cwd)).toEqual([]);
  } finally { rmSync(cwd, { force: true, recursive: true }); }
});

// Část města bez Vltavy (#1404): hladinu y = 0 nejde změřit, musí přijít z celku.
it('build-terrain: výřez bez řeky potřebuje --datum, s ním je terén posunutý o danou hladinu a nic se nehloubí', () => {
  const out = mkdtempSync(path.join(tmpdir(), 'pl-datum-'));
  const run = (...extra) => execFileSync(process.execPath, [path.resolve('tools/build-terrain.mjs'), '--bbox=50.085,14.408,50.093,14.421',
    '--dem-asc=tests/fixtures/pipeline/dem.asc', `--river=${out}/zadna.json`, `--out=${out}`, ...extra], { stdio: 'pipe', encoding: 'utf8' });
  const heights = () => decodeTerrain(readFileSync(path.join(out, 'terrain.bin')));
  try {
    expect(run('--datum=185.1')).toContain('výřez bez Vltavy, nic se nehloubí');
    const a = heights();
    run('--datum=175.1');
    const b = heights();
    expect(a.waterLevelAsl).toBeCloseTo(185.1, 3);
    expect(b.heights[0] - a.heights[0]).toBeCloseTo(10, 1);
    expect(() => run('--datum=5')).toThrow(/--datum/);
  } finally { rmSync(out, { force: true, recursive: true }); }
});
