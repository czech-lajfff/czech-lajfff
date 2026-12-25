import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildingSheetExtent, buildingSheetSource, buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import { tileWindow } from '../../tools/ipr-3d/p2-n10-rules.mjs';

const snapshot = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url), 'utf8'));
const plan = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/p56-streams.json', import.meta.url), 'utf8'));
const newSheets = {
  '57-4': { extent: [-745003, -1050015, -742492, -1047991], stem: 'BD3_Prah74' },
  '58-2': { extent: [-747519, -1046034, -744986, -1043981], stem: 'BD3_Prah82' },
  '58-3': { extent: [-747515, -1048009, -744987, -1045976], stem: 'BD3_Prah83' },
  '58-4': { extent: [-747507, -1050007, -744997, -1047981], stem: 'BD3_Prah84' },
  '59-0': { extent: [-750095, -1042057, -747488, -1039997], stem: 'BD3_Prah90' },
  '59-1': { extent: [-750006, -1044029, -747485, -1041984], stem: 'BD3_Prah91' },
  '59-2': { extent: [-750039, -1046033, -747473, -1043986], stem: 'BD3_Prah92' },
  '59-3': { extent: [-750014, -1048007, -747493, -1045989], stem: 'BD3_Prah93' },
  '59-4': { extent: [-749837, -1050029, -747496, -1047958], stem: 'BD3_Prah94' },
};

it('západní a jižní listy odpovídají inventuře a obálkám hlaviček SHP', () => {
  for (const [sheet, expected] of Object.entries(newSheets)) {
    const source = buildingSheetSource(sheet);
    const row = snapshot.sheets.find(entry => entry.sheet === sheet);
    expect(row).toBeDefined();
    expect(source.file).toBe(row.name + '.zip');
    expect([source.bytes, source.sha256, source.url]).toEqual([row.bytes, row.sha256, row.url]);
    expect(source.stem).toBe(expected.stem);
    expect(buildingSheetExtent(sheet)).toEqual(expected.extent);
  }
});

it('každá přidělená dlaždice P5/P6 má úplnou sadu listů pro okno s lemem 100 m', () => {
  expect(plan.tiles).toHaveLength(171);
  for (const row of plan.tiles) {
    const actual = buildingSheetSources({ tile: row.tile, bounds: tileWindow(row.tile), sheets: row.sheets })
      .map(source => source.sheet);
    expect(actual, `${row.district} ${row.tile.join('/')}`).toEqual(row.sheets);
  }

  const smichov = plan.tiles.find(row => row.tile.join('/') === '-2/5');
  expect(smichov.district).toBe('Praha 5');
  expect(smichov.sheets).toEqual(['57-2', '57-3']);
  expect(() => buildingSheetSources({ tile: smichov.tile, bounds: tileWindow(smichov.tile), sheets: ['57-2'] }))
    .toThrow(/chybí list IPR 57-3/);

  const dejvice = plan.tiles.find(row => row.tile.join('/') === '-4/-3');
  expect(dejvice.district).toBe('Praha 6');
  expect(dejvice.sheets).toEqual(['57-0']);

  const southWest = plan.tiles.find(row => row.tile.join('/') === '-9/10');
  expect(southWest.sheets).toEqual(['58-3', '58-4', '59-3', '59-4']);
});
