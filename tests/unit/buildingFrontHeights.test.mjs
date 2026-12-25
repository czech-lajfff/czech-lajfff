import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { surveyedBuildingHeight } from '../../tools/lib/surveyedBuildingHeight.mjs';
import { sampleGrid } from '../../tools/lib/regionBuild.mjs';
import { raise } from '../lib/roof-heights';
import { toLatLon } from '../../tools/lib/proj.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'pl-vysky-front-'));
const osm = 'tests/fixtures/pipeline/osm-building-fronts.json';
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const load = (p) => readFileSync(path.join(dir, p));
const run = (input, terrain, out = dir) =>
  execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${input}`, `--out=${out}`, ...(terrain ? [`--terrain=${terrain}`] : [])]);

const loadDetail = (out = dir) => {
  const read = (p) => readFileSync(path.join(out, p));
  const { list } = JSON.parse(read('world/index.json'));
  return list.flatMap(([x, z]) => decodeTile(read(`world/${tileFile(x, z)}`)).buildings);
};
let detail, lod;
beforeAll(() => {
  run(osm);
  detail = loadDetail();
  lod = decodeLod(load('world/lod.bin')).tiles.flatMap(t => t.buildings);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function feet(b) {
  const a = [];
  for (let i = 0; i < b.p.length; i += 2) a.push(sampleGrid(terrain, b.p[i], b.p[i + 1]) + terrain.waterLevelAsl);
  return [Math.min(...a), Math.max(...a)];
}

it('předaný DMR stavba světa nečte: mění jen otisk vstupů (kóty střech doplní až hra)', () => {
  const other = mkdtempSync(path.join(dir, 'druhy-beh-'));
  run(osm, 'public/data/terrain.bin', other);
  const files = readdirSync(path.join(dir, 'world')).sort();
  expect(readdirSync(path.join(other, 'world')).sort()).toEqual(files);
  for (const file of files.filter(f => f !== 'pipeline.json')) {
    expect(readFileSync(path.join(other, 'world', file)).equals(load(`world/${file}`)), file).toBe(true);
  }
});

it('kótu střechy zachová detail i LOD, kterým ji doplní hra; nepřičte ji od vyšší paty podruhé', () => {
  // V datech světa kóta IPR není (jiná licence, #1419).
  expect([182671128, 182671131, 30657276].map(id => detail.find(b => b.id === id)?.h)).toEqual([4.3, 4.3, 10.9]);
  const drawn = [detail, lod].map(l => raise(structuredClone(l), terrain));
  for (const [id, asl, aboveLowFoot] of [[182671128, 247.6, 21.1], [182671131, 247, 25.6], [30657276, 219.9, 24.2]]) {
    for (const buildings of drawn) {
      const b = buildings.find(b => b.id === id);
      expect(b).toBeDefined();
      const [low, high] = feet(b);
      expect(Math.abs(high + b.h - asl)).toBeLessThan(0.06);
      expect(Math.abs(high + b.h - low - aboveLowFoot)).toBeLessThan(0.2);
    }
  }
});

it('nemění kontrolní obrysy: zázemí, garáž, palác ani sousední dům ve svahu', () => {
  for (const buildings of [detail, lod]) {
    expect([182671148, 182671149, 34724838, 30657278, 182671141].map(id => buildings.find(b => b.id === id)?.h))
      .toEqual([6.9, 8.9, buildings === detail ? 3.1 : undefined, 14.2, 4.3]);
  }
});

it('přednost mají aktuální metry a změněný počet pater; nízká část nesníží neznačený zbytek obrysu', () => {
  const { elements } = JSON.parse(readFileSync(osm));
  const [a, b, c] = [30657276, 182671128, 182671131].map(id => elements.find(el => el.id === id));
  // 30657276: novější přímé měření. 182671128: mezitím opravená podlaží.
  a.tags.height = '22';
  b.tags['building:levels'] = '3';
  // 182671131: hypotetické odstranění vadných podlaží a nízká samostatná část uvnitř obrysu.
  delete c.tags['building:levels'];
  const geometry = [[-1692, -103], [-1689, -103], [-1689, -96], [-1692, -96], [-1692, -103]]
    .map(([x, z]) => { const [lat, lon] = toLatLon(x, z); return { lat, lon }; });
  const part = { id: 1, type: 'way', tags: { 'building:part': 'yes', height: '3.2' }, geometry };
  const edited = mkdtempSync(path.join(dir, 'upraveny-'));
  const input = path.join(edited, 'edited.json');
  writeFileSync(input, JSON.stringify({ elements: [...elements, part] }));
  // Pokud se spustí nepatřičná výšková korekce, skript selže: tento DMR neexistuje.
  run(input, path.join(edited, 'neni.bin'), edited);
  const got = loadDetail(edited);
  expect(got.find(r => r.id === a.id)?.h).toBe(22);
  expect(got.find(r => r.id === b.id)?.h).toBe(10.9);
  expect(got.find(r => r.id === part.id)?.h).toBe(3.2);
  const rest = got.find(r => r.id === c.id);
  expect(rest?.h).toBeGreaterThanOrEqual(15);
  expect(rest?.holes).toHaveLength(1);
});

it('při stejném hřebeni se u různých svahů ukládá jiná relativní výška', () => {
  const d = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, waterLevelAsl: 190, heights: [0, 9, 0, 9] };
  expect(surveyedBuildingHeight(d, [0, 0, 10, 0, 10, 10, 0, 10], 210)).toBe(11);
  expect(surveyedBuildingHeight(d, [0, 0, 5, 0, 5, 10, 0, 10], 210)).toBe(15.5);
});
