// Jména firem a provozoven v dlaždicích světa (#1223): pravidlo, stavba nad fixture a hotová data.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { isBusinessName, tileName } from '../../tools/lib/businessNames.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FX = path.join(ROOT, 'tests/fixtures/pipeline');
const WORLD = path.join(ROOT, 'public/data/world');
const tilesIn = dir => readdirSync(dir).filter(f => /^t_.*\.bin$/.test(f)).map(f => decodeTile(readFileSync(path.join(dir, f))));

describe('jména do dlaždic', () => {
  it.each(['Zkouška s.r.o.', 'Zkouška, s. r. o.', 'Zkouška spol. s r.o.', 'Zkouška spol s.r.o.', 'Zkouška, a.s.', 'Zkouška a. s.',
    'Zkouška v.o.s.', 'Zkouška k.s.', 'Zkouška GmbH', 'Zkouška Ltd.', 'Správní budova Zkouška, a.s. sever',
    'ZKOUŠKA S.R.O.', 'ZKOUŠKA, A.S.', 'Zkouška AG', 'Zkouška, akciová společnost', 'Zkouška, spol. s ručením omezeným'])(
    'vynechá firmu podle právní formy: %s', name => {
      expect(tileName({ building: 'office', name })).toBeUndefined();
    });
  it.each(['Metrostav', 'Renault', 'Hotel Élite', 'Zákaznické centrum T-LED'])('vynechá firmu ze seznamu: %s', name => {
    expect(tileName({ building: 'yes', name })).toBeUndefined();
  });
  it('vynechá jméno člověka u provozovny, u památky ne', () => {
    expect(tileName({ name: 'MUDr. Jan Zkušební', building: 'yes' })).toBeUndefined();
    expect(tileName({ name: 'Posilovna Mgr. Jan Zkušební', building: 'civic', leisure: 'sports_centre' })).toBeUndefined();
    expect(tileName({ name: 'Ing. arch. Jan Zkušební', building: 'yes' })).toBeUndefined();
    expect(tileName({ name: 'MUDr Jan Zkušební', building: 'yes' })).toBeUndefined();
    expect(tileName({ name: 'Park Ing. Karla Zkušebního', leisure: 'park' }, undefined, true)).toBe('Park Ing. Karla Zkušebního');
    const stone = { name: 'MUDr. Jan Zkušební', historic: 'memorial', memorial: 'stolperstein' };
    expect(tileName(stone, 'historic')).toBe(stone.name);
    expect(tileName({ name: 'Ing. Jan Zkušební', tourism: 'information', information: 'board' }, 'information')).toBe('Ing. Jan Zkušební');
  });
  it('škole a poliklinice nechá jméno bez právní formy', () => {
    expect(tileName({ building: 'civic', amenity: 'college', name: 'SPŠ dopravní, a.s.' })).toBe('SPŠ dopravní');
    expect(tileName({ building: 'school', name: 'Škola spol. s r.o.' })).toBe('Škola');
    expect(tileName({ building: 'yes', amenity: 'clinic', name: 'Poliklinika Budějovická - MEDICON, a.s.' })).toBe('Poliklinika Budějovická');
  });
  it.each([
    ['Müllerova vila', { building: 'house', historic: 'building' }], ['palác Generali', { building: 'apartments' }],
    ['O2 arena', { building: 'stadium' }], ['Základní škola Dr. Edvarda Beneše', { building: 'school' }],
    ['Dům národnostních menšin, o.p.s.', { building: 'yes' }], ['Kostel sv. Václava', { building: 'church' }],
    ['Městský soud v Praze', { building: 'civic' }], ['Divadlo K. S. Stanislavského', { building: 'yes' }], ['Vila A. S. Zkušebního', { building: 'yes' }], ['Veslařský klub Smíchov', { building: 'yes' }],
  ])('nechá %s', (name, tags) => expect(tileName({ ...tags, name })).toBe(name));
});

it('build-world nad fixture firmy nezapíše, tvary budov nechá', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pl-jmena-'));
  try {
    const osm = JSON.parse(readFileSync(path.join(FX, 'osm.json'), 'utf8'));
    const build = (out, rename) => {
      const elements = osm.elements.map(e => (rename[e.tags?.name] ? { ...e, tags: { ...e.tags, name: rename[e.tags.name] } } : e));
      const input = path.join(dir, `${out}.json`);
      writeFileSync(input, JSON.stringify({ ...osm, elements }));
      execFileSync(process.execPath, [path.join(ROOT, 'tools/build-world.mjs'), `--osm=${input}`, `--out=${path.join(dir, out)}`,
        '--bbox=50.085,14.408,50.089,14.418'], { cwd: ROOT, stdio: 'pipe' });
      return tilesIn(path.join(dir, out, 'world'));
    };
    const before = build('a', {});
    // Dům má části, takže se ověří i předání jména z obrysu.
    const after = build('b', { 'Roh (test)': 'Zkouška s.r.o.', 'Dům (test)': 'Metrostav', 'Park (test)': 'Zkouška, a.s.' });
    const names = tiles => new Set(tiles.flatMap(t => [...t.buildings, ...t.areas, ...t.pois]).map(r => r.name).filter(Boolean));
    expect([...names(before)]).toEqual(expect.arrayContaining(['Roh (test)', 'Dům (test)', 'Park (test)']));
    const gone = ['Roh (test)', 'Dům (test)', 'Park (test)'];
    expect(names(after)).toEqual(new Set([...names(before)].filter(n => !gone.includes(n))));
    const shapes = tiles => tiles.map(t => t.buildings.map(({ name: _, ...b }) => b));
    expect(shapes(after)).toEqual(shapes(before));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120000);

// Hotová data se kontrolují, až když je přestaví aktuální pipeline. Do té doby hlásí zastaralý otisk pipeline-hash.test.ts.
const rebuilt = JSON.parse(readFileSync(path.join(WORLD, 'pipeline.json'), 'utf8')).pipelineHash === worldPipelineHash().pipelineHash;
it.skipIf(!rebuilt)('hotové dlaždice neobsahují jména firem', () => {
  const found = new Set();
  for (const t of tilesIn(WORLD)) for (const r of [...t.buildings, ...t.areas, ...t.pois]) if (r.name && isBusinessName(r.name)) found.add(r.name);
  expect([...found]).toEqual([]);
}, 60000);
