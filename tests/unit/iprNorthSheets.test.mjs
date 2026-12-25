import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildingSheetSource, buildingSheetSources, releasedBeforeNorthSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { batchCatalog } from '../../tools/ipr-3d/batches.mjs';

const snapshot = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url), 'utf8'));

describe('severní řada listů IPR 54-0 až 58-0', () => {
  it.each(['54-0', '55-0', '56-0', '57-0', '58-0'])('list %s odpovídá inventuře listů', sheet => {
    const source = buildingSheetSource(sheet);
    const name = source.file.replace(/\.zip$/, '');
    const row = snapshot.sheets.find(entry => entry.name === name);
    expect(row).toBeDefined();
    expect([source.bytes, source.sha256, source.url]).toEqual([row.bytes, row.sha256, row.url]);
    expect(source.stem).toBe('BD3_Prah' + sheet[1] + '0');
  });
});

describe('listy Krav řad 9 a 8 pro sever Prahy 8', () => {
  const north = ['24-9', '25-9', '26-9', '27-9', '28-9', '29-9', '25-8', '26-8', '27-8', '28-8'];
  it.each(north)('list %s odpovídá inventuře listů', sheet => {
    const source = buildingSheetSource(sheet);
    const row = snapshot.sheets.find(entry => entry.sheet === sheet);
    expect(row.name + '.zip').toBe(source.file);
    expect([source.bytes, source.sha256, source.url]).toEqual([row.bytes, row.sha256, row.url]);
    expect(source.stem).toBe('BD3_Krav' + sheet[1] + sheet[3]);
  });

  it('list 29-8 bez archivu v katalogu zůstává nedefinovaný', () => {
    expect(snapshot.sheets.find(entry => entry.sheet === '29-8').url).toBeUndefined();
    expect(() => buildingSheetSource('29-8')).toThrow(/Neznámý list/);
  });

  it('okno severní dlaždice musí uvést listy řady 9 i sousední řady 0', () => {
    // Dlaždice 5/-8 (V12) zasahuje lemem do 25-9 i 55-0.
    const bounds = [2460, -4040, 3040, -3460];
    expect(buildingSheetSources({ tile: [5, -8], bounds, sheets: ['55-0', '25-9'] }).map(s => s.sheet)).toEqual(['25-9', '55-0']);
    expect(() => buildingSheetSources({ tile: [5, -8], bounds, sheets: ['25-9'] })).toThrow(/chybí list IPR 55-0/);
  });
});

describe('výjimka pro dávky vydané před listy 56-0 až 58-0', () => {
  it('jmenuje přesně čtyři vydané dávky, které v main existují beze změny', () => {
    expect(releasedBeforeNorthSheets.map(row => row.tile.join('_')).sort())
      .toEqual(['-1_-2', '-5_-2', '0_-2', '1_-2']);
    for (const row of releasedBeforeNorthSheets) {
      const batch = JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/batches/t_${row.tile.join('_')}.json`, import.meta.url), 'utf8'));
      expect(batch.tile).toEqual(row.tile);
      expect(batch.bounds).toEqual(row.bounds);
      expect([...batch.sheets].sort()).toEqual(row.sheets);
      expect(row.omitted.every(sheet => ['56-0', '57-0', '58-0'].includes(sheet))).toBe(true);
    }
  });

  it.each(releasedBeforeNorthSheets.map(row => [row.tile, row]))('vydaná dávka %j se přijme bez nových listů', (tile, row) => {
    const sources = buildingSheetSources({ tile, bounds: row.bounds, sheets: [...row.sheets].reverse() });
    expect(sources.map(s => s.sheet)).toEqual(row.sheets);
  });

  it.each(releasedBeforeNorthSheets.map(row => [row.tile, row]))('jiná dávka téže dlaždice %j musí uvést všechny listy', (tile, row) => {
    const full = [...row.sheets, ...row.omitted].sort();
    expect(buildingSheetSources({ tile, bounds: row.bounds, sheets: full }).map(s => s.sheet)).toEqual(full);
    // Posunuté okno, jiná dlaždice nebo jiný výběr výjimku nedostanou.
    const shifted = [row.bounds[0] - 1, ...row.bounds.slice(1)];
    expect(() => buildingSheetSources({ tile, bounds: shifted, sheets: row.sheets })).toThrow(/chybí list IPR (56|57|58)-0/);
    expect(() => buildingSheetSources({ tile: [tile[0], tile[1] - 1], bounds: row.bounds, sheets: row.sheets }))
      .toThrow(/chybí list IPR (56|57|58)-0/);
    expect(() => buildingSheetSources({ bounds: row.bounds, sheets: row.sheets })).toThrow(/chybí list IPR (56|57|58)-0/);
  });

  it('katalog dávek přijme všechny vydané dávky', () => {
    expect(() => batchCatalog()).not.toThrow();
  });
});
