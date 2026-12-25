import { describe, expect, it } from 'vitest';
import { floodScenario } from '../../src/data/scenarios/floodCatalog';
import { CHUCHLE_ID, HOUR_MS, importChmiHourly } from '../../src/sim/chmiHourly';
import { riverReferenceAt } from '../../src/data/scenarios/floodSections';
import { RiverMask } from '../../src/world/river';

const start = '2013-06-02T00:00:00Z';
const hour = (h: string) => `2013-06-02T${h}:00:00Z`;
const end = hour('04');
const fixture = (tsConID: string, unit: string, values: unknown[][]) =>
  ({ tsConID, unit, tsData: { type: 'DataCollection', data: { header: 'DT,VAL', values } } });
const wrap = (...tsList: ReturnType<typeof fixture>[]) => ({ objID: CHUCHLE_ID, tsList });
const qh = (values: unknown[][]) => fixture('QH', 'M3_S', values);

describe('hodinový archiv ČHMÚ', () => {
  it('čte podle druhu, drží UTC a jednotky, ořezává na [od, do) a nevyplňuje mezery', () => {
    const hh = fixture('HH', 'CM', [[hour('00'), 100], [hour('01'), 140]]);
    const q = qh([['2013-06-01T23:00:00Z', 2], [hour('00'), 3], [hour('02'), 5], [end, 9]]);
    for (const raw of [wrap(hh, q), wrap(q, hh)]) {
      const byKind = Object.fromEntries(importChmiHourly(raw, start, end).tsList.map((s) => [s.tsConID, s]));
      expect(byKind.QH.unit).toBe('M3_S');
      expect(byKind.HH.unit).toBe('CM');
      expect(byKind.QH.tsData.data.values).toEqual([[hour('00'), 3], [hour('02'), 5]]);
      expect(byKind.HH.tsData.data.values).toEqual(hh.tsData.data.values);
    }
  });

  it.each([
    ['záporný průtok', wrap(qh([[start, -1]]))],
    ['nenumerická hodnota', wrap(qh([[start, '1']]))],
    ['neznámá jednotka', wrap(fixture('HH', 'M', [[start, 1]]))],
    ['záměna jednotek', wrap(fixture('QH', 'CM', [[start, 1]]))],
    ['duplicitní čas', wrap(qh([[start, 1], [start, 2]]))],
    ['neseřazený čas', wrap(qh([[hour('01'), 1], [start, 2]]))],
    ['čas bez UTC', wrap(qh([['2013-06-02T01:00:00', 1]]))],
    ['neplatné datum 31. června', wrap(qh([['2013-06-31T01:00:00Z', 1]]))],
    ['duplicitní řada', wrap(qh([[start, 1]]), qh([[start, 1]]))],
    ['chybějící QH', wrap(fixture('HH', 'CM', [[start, 1]]))],
    ['cizí profil', { ...wrap(qh([[start, 1]])), objID: 'cizí' }],
  ])('odmítne vadná data: %s', (_label, data) => {
    expect(() => importChmiHourly(data, start, end)).toThrow(/ČHMÚ/);
  });

  it.each([
    [2002, 336, 5160, ['2002-08-14T10:00:00Z', '2002-08-14T11:00:00Z', '2002-08-14T12:00:00Z']],
    [2013, 240, 3040, ['2013-06-04T03:00:00Z', '2013-06-04T04:00:00Z']],
  ] as const)('výřez %i je úplný a zachovává všechny hodiny maxima QH', (year, hours, max, peaks) => {
    const { hydro, start, end, zone, source } = floodScenario(year);
    expect(zone).toBe('Europe/Prague');
    expect(source.stationId).toBe(CHUCHLE_ID);
    expect(hydro.tsList.map((s) => s.tsConID).sort()).toEqual(year === 2002 ? ['QH'] : ['HH', 'QH']);
    expect(Date.parse(end) - Date.parse(start)).toBe(hours * HOUR_MS);
    for (const series of hydro.tsList) {
      expect(series.tsData.data.values).toHaveLength(hours);
      series.tsData.data.values.forEach(([time], i) => expect(Date.parse(time)).toBe(Date.parse(start) + i * HOUR_MS));
    }
    const values = hydro.tsList.find((s) => s.tsConID === 'QH')!.tsData.data.values;
    expect(Math.max(...values.map(([, v]) => v))).toBe(max);
    expect(values.filter(([, v]) => v === max).map(([time]) => time)).toEqual(peaks);
    if (year === 2002) expect(Math.max(...values.slice(2 * 24, 3 * 24).map(([, v]) => v))).toBe(1540);
    if (year === 2013) {
      const hh = hydro.tsList.find((s) => s.tsConID === 'HH')!.tsData.data.values;
      expect(Math.max(...hh.map(([, v]) => v))).toBe(544);
    }
  });

  it('rozliší nulu hladiny od souše na referenčním řezu', () => {
    const area = { id: 1, k: 'water' as const, p: new Float32Array([-8, -8, 8, -8, 8, 8, -8, 8]) };
    const water = new RiverMask([area], null, { minX: -16, maxX: 16, minZ: -16, maxZ: 16 });
    const terrain = { water, waterLevelAt: water.levelAt.bind(water) };
    expect(riverReferenceAt(terrain, [50.0875, 14.4213])).toEqual({ poolId: 'vltava', level: 0 });
    expect(riverReferenceAt(terrain, [50.0875, 14.4215])).toBeNull();
  });
});
