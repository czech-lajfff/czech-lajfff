import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  buildingSheetExtent, buildingSheetSource, buildingSheetSources,
} from '../../tools/ipr-3d/building-sheets.mjs';
import { tileWindow } from '../../tools/ipr-3d/p2-n10-rules.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/${file}`, import.meta.url), 'utf8'));
const plan = read('bbox-streams.json');
const snapshot = read('inventory-snapshot.json');

it('nové listy 54-2 až 56-4 odpovídají inventuře a obálkám hlaviček SHP', () => {
  expect(plan.addedSheets).toHaveLength(6);
  for (const expected of plan.addedSheets) {
    const source = buildingSheetSource(expected.sheet);
    const row = snapshot.sheets.find(entry => entry.sheet === expected.sheet);
    expect(row, expected.sheet).toBeDefined();
    expect(source).toMatchObject({
      id: expected.id,
      file: expected.file,
      revision: expected.revision,
      date: expected.date,
      bytes: expected.bytes,
      sha256: expected.sha256,
    });
    expect([source.bytes, source.sha256, source.url]).toEqual([row.bytes, row.sha256, row.url]);
    expect(buildingSheetExtent(expected.sheet)).toEqual(expected.extent);
  }
});

it('ML všech listů odpovídá názvu souboru archivu IPR', () => {
  // Inventura eviduje i 29-8, pro který však není dostupný archiv a katalog ho neobsahuje.
  for (const { sheet } of snapshot.sheets.filter(row => row.sheet !== '29-8')) {
    const source = buildingSheetSource(sheet);
    const expectedStem = source.file.replace(/_shp\.zip$/, '').replace(/_(\d+)-(\d+)$/, '$1$2');
    expect(source.stem, `${sheet}: ${source.file}`).toBe(expectedStem);
  }
});

it('všech 180 neobsazených oken má úplnou sadu listů IPR s lemem 100 m', () => {
  expect(plan.tiles).toHaveLength(180);
  for (const row of plan.tiles) {
    const sheets = buildingSheetSources({
      tile: row.tile, bounds: tileWindow(row.tile), sheets: row.sheets,
    }).map(source => source.sheet);
    expect(sheets, `${row.district} ${row.tile.join('/')}`).toEqual(row.sheets);
  }
});
