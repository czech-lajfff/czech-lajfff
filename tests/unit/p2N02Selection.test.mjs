import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { chooseRoofCandidates, mappingsOutsideSection, roofBenefit, roofScorePerPrice, toTsv } from '../../tools/ipr-3d/p2-n02-selection.mjs';

describe('p2-02: výběr podle ceny s rezervou', () => {
  it('odmítá skóre mimo konečný rozsah', () => {
    expect(() => roofScorePerPrice({ benefit: Infinity, gzipBytes: 5, viewTriangles: 1 })).toThrow('Neplatné vstupy');
  });

  it('váží přínos plochou, IoU a omezenou výškou', () => {
    expect(roofBenefit({ areaM2: 100, iou: 0.8, heightM: 30 })).toBeCloseTo(120);
    expect(roofBenefit({ areaM2: 100, iou: 0.8, heightM: 80 })).toBeCloseTo(120);
    expect(roofScorePerPrice({ benefit: 120, gzipBytes: 20, viewTriangles: 5 })).toBe(3);
  });

  it('vybírá stabilně podle skóre a nepřekročí žádný vstupní limit', () => {
    const rows = [
      { osmId: 3, scorePerPrice: 3, benefit: 40, gzipBytesEstimate: 100, viewTrianglesEstimate: 600 },
      { osmId: 2, scorePerPrice: 2, benefit: 30, gzipBytesEstimate: 100, viewTrianglesEstimate: 600 },
      { osmId: 1, scorePerPrice: 1, benefit: 20, gzipBytesEstimate: 100, viewTrianglesEstimate: 600 },
    ];
    const picked = chooseRoofCandidates(rows, { limits: { objects: 3, binGzipBytes: 150, proxyTriangles: 1_200 } });
    expect(picked.selected.map(r => r.osmId)).toEqual([3, 2]);
    expect(picked.skipped.get(rows[2])).toBe('konzervativní proxy překročila 1200 tris');
  });

  it('ověřuje přesný gzip celého oddílu přes sestavovací callback', () => {
    const rows = [1, 2].map(osmId => ({ osmId, scorePerPrice: 1, benefit: 10,
      gzipBytesEstimate: 50, viewTrianglesEstimate: 20, sectionGzipBytes: 300 }));
    const picked = chooseRoofCandidates(rows, {
      limits: { objects: 128, binGzipBytes: 16_384, proxyTriangles: 2_750 },
      canAdd: (selected, row) => selected.reduce((n, r) => n + r.sectionGzipBytes, row.sectionGzipBytes) <= 500 || 'limit 48 KiB oddílu',
    });
    expect(picked.selected.map(r => r.osmId)).toEqual([1]);
    expect(picked.skipped.get(rows[1])).toBe('limit 48 KiB oddílu');
  });

  it('ignoruje při přepočtu jen vlastní sloty tohoto oddílu', () => {
    const mappings = {
      't_2_3.bin': [{ slot: 5128, id: 1 }, { slot: 5200, id: 2 }, { slot: 500, id: 3 }],
      't_2_2.bin': [{ slot: 5128, id: 4 }],
    };
    expect(mappingsOutsideSection(mappings, { tile: 't_2_3.bin', firstSlot: 5128, lastSlot: 5255 }))
      .toEqual([mappings['t_2_3.bin'][2], mappings['t_2_2.bin'][0]]);
  });

  it('udržuje dlaždici a sloty v přesném rozsahu oddílu p2-02', () => {
    const batch = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/batches/t_2_3.json', import.meta.url), 'utf8'));
    const slots = batch.buildings.map(row => row.slot);
    expect(batch.tile).toEqual([2, 3]);
    expect(slots.length).toBeLessThanOrEqual(128);
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots).toEqual([...slots].sort((a, b) => a - b));
    expect(slots.every(slot => slot >= 5_128 && slot <= 5_255)).toBe(true);
  });

  it('vypisuje pevné TSV sloupce a neutralizuje zalomení buněk', () => {
    expect(toTsv([{ osmId: 7, iprId: 9, tile: 't_1_2.bin', result: 'ok', reason: 'a\tb\nc' }]))
      .toBe('OSM ID\tIPR ID\tdlaždice\tvýsledek\tdůvod\n7\t9\tt_1_2.bin\tok\ta b c\n');
  });
});
