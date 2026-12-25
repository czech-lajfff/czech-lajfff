// Nepokryté exporty pilot.mjs: prepareObjects a matchBridges na malých syntetických vstupech.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { prepareObjects, matchBridges } from '../../tools/ipr-3d/pilot.mjs';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { roadFootprint } from '../../tools/ipr-3d/geometry.mjs';

const E = -744394.764;
const N = -1042613.441;
const a = [E, N, 250];
const b = [E + 10, N, 250];
const c = [E + 10, N + 10, 250];
const d = [E, N + 10, 250];
const face = (id: number, type: string, rings: number[][][], date = '202001', record = 1) =>
  ({ id, type, rings, date, record });

describe('pilot: prepareObjects', () => {
  it('převede střechu, detail a stěnu a seřadí objekty podle id', () => {
    const roof = face(20, 'Strecha', [[a, b, c, d]], '202001', 11);
    const detail = face(20, 'Detail', [[a, b, c]], '201901', 12);
    const wall = face(20, 'Stena', [[a, b, c, d]], '202002', 13);
    const bridge = face(10, 'Most', [[a, b, c]], '2020', 21);
    const result = prepareObjects([roof, wall, detail, bridge], 185.2);
    expect(result.map((o: { id: number }) => o.id)).toEqual([10, 20]);

    const first = result[0];
    expect(first.faces).toHaveLength(1);
    expect(first.faces[0].kind).toBe(3);
    expect(first.walls).toEqual([]);
    expect(first.dates).toEqual(['2020']);

    const second = result[1];
    expect(second.faces.map((f: { kind: number }) => f.kind).sort()).toEqual([1, 1, 2]);
    expect(second.walls).toHaveLength(1);
    expect(second.walls[0]).toHaveLength(5);
    expect(second.dates).toEqual(['201901', '202001', '202002']);
    expect(second.invalid).toEqual([]);
    expect(second.footprint.length).toBeGreaterThan(0);
  });

  it('neplatný prstenec uloží do invalid a neznámý typ přeskočí', () => {
    const bad = face(5, 'Strecha', [], '2020', 77);
    const unknown = face(6, 'Neznamy', [[a, b, c]]);
    const result = prepareObjects([bad, unknown], 185.2);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(5);
    expect(result[0].invalid).toHaveLength(1);
    expect(result[0].invalid[0]).toMatchObject({ record: 77, type: 'Strecha' });
    expect(result[0].invalid[0].reason).toMatch(/prstenec|vrchol/i);
    expect(result[0].footprint).toEqual([]);
  });

  it('odmítne neplatnou kótu Bpv nebo datum a zapíše důvod do invalid', () => {
    const lowBpv = face(7, 'Strecha', [[[E, N, 50], [E + 5, N, 50], [E, N + 5, 50]]]);
    const result = prepareObjects([lowBpv], 185.2);
    expect(result).toHaveLength(1);
    expect(result[0].faces).toEqual([]);
    expect(result[0].invalid[0].reason).toMatch(/Bpv|datum/i);
  });
});

describe('pilot: matchBridges', () => {
  const record = (id: number, p: number[], extra: Record<string, unknown> = {}) =>
    ({ id, bridge: 1, p, w: 10, ...extra });
  const deck = (roads: { id: number; bridge?: number; tunnel?: number; p: number[]; w: number }[]) => roadFootprint(roads);

  it('přijme shodnou mostovku s doloženým ID IPR', () => {
    const road = record(1, [0, 0, 100, 0]);
    const objects = [{ id: 301, footprint: deck([road]) }];
    const selection = [{ slot: 21, section: 'jižní', iprId: 301, ids: [1] }];
    const rows = matchBridges([road], objects, selection);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ slot: 21, name: 'jižní', osmIds: [1], status: 'accepted' });
    expect(rows[0].candidates[0].id).toBe(301);
    expect(rows[0].candidates[0].iou).toBeCloseTo(1, 6);
    expect(rows[0].candidates[0].offset).toBeCloseTo(0, 6);
  });

  it('odmítne jiné ID IPR i kandidáta bez překryvu', () => {
    const road = record(1, [0, 0, 100, 0]);
    const objects = [{ id: 301, footprint: deck([road]) }];
    const wrong = matchBridges([road], objects, [{ slot: 21, section: 'jižní', iprId: 302, ids: [1] }]);
    expect(wrong[0].status).toBe('rejected');
    expect(wrong[0].reason).toMatch(/doložené ID IPR/);

    const far = record(2, [500, 0, 600, 0]);
    const farObjects = [{ id: 301, footprint: deck([far]) }];
    const none = matchBridges([road], farObjects, [{ slot: 21, section: 'jižní', iprId: 301, ids: [1] }]);
    expect(none[0]).toMatchObject({ status: 'rejected', reason: 'Žádný geometrický překryv.', candidates: [] });
  });

  it('označí dva stejné kandidáty za nejednoznačné', () => {
    const road = record(1, [0, 0, 100, 0]);
    const footprint = deck([road]);
    const objects = [{ id: 301, footprint }, { id: 302, footprint }];
    const rows = matchBridges([road], objects, [{ slot: 21, section: 'jižní', iprId: 301, ids: [1] }]);
    expect(rows[0].status).toBe('ambiguous');
    expect(rows[0].reason).toMatch(/malý odstup/);
  });

  it('spojí větve jednoho mostu podle ids a odmítne chybějící, nebridgeovou nebo tunelovou větev', () => {
    const first = record(1, [0, 0, 50, 0]);
    const second = record(2, [50, 0, 100, 0]);
    const footprint = roadFootprint([first, second]);
    const rows = matchBridges([first, second], [{ id: 301, footprint }],
      [{ slot: 21, section: 'jižní', iprId: 301, ids: [1, 2] }]);
    expect(rows[0]).toMatchObject({ status: 'accepted', osmIds: [1, 2] });

    for (const records of [
      [second],
      [record(1, [0, 0, 100, 0], { bridge: undefined })],
      [record(1, [0, 0, 100, 0], { tunnel: 1 })],
    ]) {
      expect(() => matchBridges(records, [{ id: 301, footprint }],
        [{ slot: 21, section: 'jižní', iprId: 301, ids: [1] }]))
        .toThrow('V herních datech chybí větev mostu (jižní).');
    }
  });
});
