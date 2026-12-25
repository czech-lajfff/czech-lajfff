import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, tileFile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import {
  buildingSheetSource, buildingSheetSources, checkSheetMembers, matchBuildingWindow, prepareSheetObjects, readBuildingSheets,
} from '../../tools/ipr-3d/building-sheets.mjs';
import { borderProofs } from '../../tools/ipr-3d/border-roofs.mjs';
import { acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { ujezdCuts } from '../../tools/ipr-3d/ujezd-verified-cuts.mjs';
import { verifiedRoofCuts } from '../../tools/ipr-3d/verified-roof-cuts.mjs';
import { vojtesskaCuts } from '../../tools/ipr-3d/vojtesska-cuts.mjs';
import { encodeBuildingTiles } from '../../tools/ipr-3d/tiles.mjs';

const four = ['56-1', '56-2', '57-1', '57-2'];
const south = [
  [[0, 1], [-200, 300, 700, 1200], four],
  [[1, 1], [400, 400, 1100, 1100], four],
  [[1, 2], [400, 900, 1100, 1600], four],
  [[0, 2], [-100, 900, 600, 1600], four],
  [[-1, 2], [-600, 900, 100, 1600], ['57-1', '57-2']],
];
const previous = [
  [[-1, 1], [-700, 300, 200, 1200]],
  [[-2, 1], [-1100, 400, -400, 1100]],
  [[-3, 1], [-1600, 400, -900, 1100]],
];

it.each(south)('okno %j vyžaduje všechny listy včetně lemu', (tile, bounds, sheets) => {
  const sources = buildingSheetSources({ tile, bounds, sheets: [...sheets].reverse() });
  expect(sources.map(s => s.sheet)).toEqual(sheets);
  for (const missing of sheets) {
    const remaining = sheets.filter(s => s !== missing);
    expect(() => buildingSheetSources({ tile, bounds, sheets: remaining }))
      .toThrow(remaining.length ? 'chybí list IPR ' + missing : 'Prázdný nebo duplicitní výběr');
  }
});

it.each(previous)('v okně D7 %j doplní konkurenci bez změny výběru', (tile, bounds) => {
  const batch = { tile, bounds, sheets: ['57-1'] };
  expect(buildingSheetSources(batch).map(s => s.sheet)).toEqual(['57-1', '57-2']);
  expect(batch.sheets).toEqual(['57-1']);
  expect(() => buildingSheetSources({ ...batch, bounds: [bounds[0] - 1, ...bounds.slice(1)] }))
    .toThrow('chybí list IPR 57-2');
});

it.each([
  [[1, 3], [400, 1400, 1100, 2100], ['56-2', '57-2']],
  [[2, 2], [900, 900, 1600, 1600], ['56-1', '56-2']],
  [[-1, 4], [-600, 1900, 100, 2600], ['57-2']],
  [[0, 5], [-100, 2400, 600, 3100], ['57-2', '57-3']],
  [[1, 5], [400, 2400, 1100, 3100], ['56-2', '56-3', '57-2', '57-3']],
])('přednačtení dlaždice Prahy 2 %j vyžaduje úplný výběr listů včetně 100m lemu', (tile, bounds, sheets) => {
  const sources = buildingSheetSources({ tile, bounds, sheets: [...sheets].reverse() });
  expect(sources.map(s => s.sheet)).toEqual(sheets);
  for (const missing of sheets) {
    const remaining = sheets.filter(s => s !== missing);
    expect(() => buildingSheetSources({ tile, bounds, sheets: remaining }))
      .toThrow(remaining.length ? 'chybí list IPR ' + missing : 'Prázdný nebo duplicitní výběr');
  }
});

it.each([
  ['56-3', 'BD3_Prah63', 'BD3_Prah_6-3_shp.zip', 71985816,
    '644362c1754284a3878198543a4db4ae10c5da323455cb7339455966d67fb116'],
  ['57-3', 'BD3_Prah73', 'BD3_Prah_7-3_shp.zip', 58474911,
    'fbce7da3b56926c645be50f5051389c8d46b87b527131c1fc95c20563247d279'],
])('zdroj listu %s je připnutý v inventuře', (sheet, stem, file, bytes, sha256) => {
  expect(buildingSheetSource(sheet)).toMatchObject({ sheet, stem, file, bytes, sha256,
    url: expect.stringContaining('/items/'), license: 'CC BY 4.0', attribution: 'datový podklad © IPR Praha' });
});

it.each([
  ['56-1', '56-2', 'Prah62', 500, 138340828],
  ['57-1', '57-2', 'Prah72', 0, 89428411],
])('jižní lem %s zasáhne do %s ještě před hranicí kladu', (north, sheet, ml, x, bytes) => {
  const core = [x, 800, x + 20, 820], bounds = [x, 800, x + 20, 920];
  const sheets = [north, sheet];
  expect(() => buildingSheetSources({ bounds: core, sheets })).toThrow(sheet + ' je mimo okno');
  expect(() => buildingSheetSources({ bounds, sheets: [north] })).toThrow('chybí list IPR ' + sheet);
  const [, source] = buildingSheetSources({ bounds, sheets });
  expect(source).toMatchObject({
    sheet, stem: 'BD3_' + ml, bytes, revision: '2020-07-17', date: '2023-11-20',
    license: 'CC BY 4.0', attribution: 'datový podklad © IPR Praha',
  });
  const members = ['shp', 'dbf', 'prj', 'cpg'].map(ext => source.stem + '.' + ext);
  checkSheetMembers(sheet, members);
  expect(() => checkSheetMembers(sheet, [...members, members[0]])).toThrow(members[0]);
  expect(() => checkSheetMembers(sheet, members.slice(1))).toThrow(members[0]);
  const records = [{ id: 8, sheet: ml, record: 1 }];
  expect(() => prepareSheetObjects([{ sheet: north, records }], 185)).toThrow('ML v DBF');
});

it('nesloučí ID_BUD různých listů na jižním švu', () => {
  const groups = ['Prah62', 'Prah72'].map((sheet, i) => ({
    sheet: i ? '57-2' : '56-2', records: [{ sheet, id: 8, record: 1 }],
  }));
  expect(() => prepareSheetObjects(groups, 185)).toThrow(/ID_BUD 8.*56-2.*57-2/);
});

// Volitelně v sestavě se skutečnými dvojicemi JSON + BIN, bez zápisu do hry.
if (process.env.IPR_SOUTH_RAW) {
  const dir = rawDirectory(process.env.IPR_SOUTH_RAW);
  const { waterLevelAsl } = decodeTerrain(readFileSync('public/data/terrain.bin'));
  for (const [tile] of [...south, ...previous]) {
    const file = tileFile(...tile);
    it(file + ' – reprodukce schválených vazeb a bajtů z archivů', async () => {
      const batch = JSON.parse(readFileSync('tools/ipr-3d/batches/' + file.replace('.bin', '.json')));
      expect(batch.tile).toEqual(tile);
      const records = [];
      const { objects } = await readBuildingSheets(dir, batch, waterLevelAsl, (...args) => {
        const source = readShapeArchive(...args);
        for (const row of source) records.push(row);
        return source;
      });
      const { rows } = matchBuildingWindow('public/data/world', batch, objects, batch.buildings);
      const worldSha = createHash('sha256').update(unpackWorldSync(readFileSync('public/data/world/' + file))).digest('hex');
      const cut = verifiedRoofCuts(file, rows, acceptedObjects(rows, objects), worldSha, ujezdCuts);
      const accepted = vojtesskaCuts(file, rows, cut, worldSha, records, waterLevelAsl);
      expect(accepted.map(o => [o.slot, o.id])).toEqual(batch.buildings.map(b => [b.slot, b.iprId]));
      // Toto okno převádí jediného vlastníka. Zahrň pouze jeho schválená pokračování.
      const borders = new Map(borderProofs.filter(p => p.owner === file).map(p => {
        expect(batch.buildings).toContainEqual({ slot: p.slot, id: p.osm, iprId: p.ipr });
        expect(accepted.find(o => o.slot === p.slot)?.sheet).toBe(p.sheet);
        return [p.slot, p];
      }));
      const tiles = encodeBuildingTiles(accepted, { borders, compactAbove: 16 * 1024 });
      expect(tiles.map(t => t.file)).toEqual([file]);
      const { bytes } = tiles[0];
      expect(bytes.equals(readFileSync('public/data/ipr-3d/' + file))).toBe(true);
      const faces = decodeIprTile(Uint8Array.from(bytes).buffer, ...tile);
      const links = rows.map(r => ({ slot: r.slot, id: r.osmIds[0] }));
      const expected = new Map(batch.buildings.map(b => [b.slot, b.id]));
      expect(bindIprBuildingTile(faces, expected, links)?.size).toBe(batch.buildings.length);
    }, 60000);
  }
}
