import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { cycleStamp, ringPanels, splitRings } from '../../tools/ipr-3d/ring-panels.mjs';
import * as geometry from '../../tools/ipr-3d/geometry.mjs';

const west = [[[0,0,10], [0,4,10], [2,4,12], [2,0,10]]];
const east = [[[2,0,14], [2,1,14], [2,4,14], [4,4,14], [4,0,14]]];

it('dělí před projekcí, zachová vlastní profil i při obráceném pořadí a konci styku', () => {
  const result = splitRings([west, east], 0);
  expect(result[0][0][3]).toEqual([2,1,10.5]);
  expect(result[1]).toEqual(east);
  expect(splitRings([east, west], 0).reverse()).toEqual(result);
  const end = [[[2,0,14], [2,1,14], [4,1,14], [4,0,14]]];
  expect(splitRings([west, end], 0)[0]).toEqual(result[0]);
});

it('odmítne degeneraci, dvojí nárok, křížení a zánik stupně na mřížce', () => {
  expect(() => splitRings([[[...west[0], west[0][0]]]], 0)).toThrow(/Nulová/);
  expect(() => splitRings([west, east, east], 0)).toThrow(/Dvojí/);
  for (const [y, error] of [[10, /Křížení/], [10.5001, /Zánik/]]) {
    const other = structuredClone(east);
    other[0][1][2] = y;
    expect(() => splitRings([west, other], 0)).toThrow(error);
  }
});

it('chrání otvor, odmítne chybné vinutí a vnitřní překryv i bez shodné hrany', () => {
  const ring = r => r.map(([x, y]) => [-744000 + x, -1042700 + y, 210]);
  const outer = ring([[0,0], [0,6], [6,6], [6,0]]);
  const hole = ring([[2,2], [4,2], [4,4], [2,4]]);
  const mesh = roofRings => ringPanels({ roofRings, datum: 185, faces: [] });
  const panels = mesh([[outer, hole]]);
  expect(panels).toHaveLength(8);
  expect(panels.every(t => geometry.cross(t.points)[1] < 0)).toBe(true);
  expect(() => mesh([[outer, hole.slice().reverse()]])).toThrow();
  expect(() => mesh([[outer], [hole.slice().reverse()]])).toThrow(/překryv/);
});

it('nepřijme dílčí triangulaci s vynechanou hranou, i když zbývající líc je platný', () => {
  const ring = west[0].map(([x, y]) => [-744000 + x, -1042700 + y, 210]);
  const original = geometry.triangulateFace;
  const partial = vi.spyOn(geometry, 'triangulateFace').mockImplementationOnce(rs => original(rs).slice(1));
  try {
    expect(() => ringPanels({ roofRings: [[ring]], datum: 185, faces: [] })).toThrow(/Vynechaná hrana/);
  } finally {
    partial.mockRestore();
  }
});

it('D123 zachová protější profily i vedle strmé desky, odmítne křížení a dvojí nárok', () => {
  const panel = points => [points.map(([x, y, h]) => [-744000 + x, -1042700 + y, 210 + h])];
  const slope = panel([[0,0,0], [0,1,0], [1,1,3], [1,0,3]]);
  const step = panel([[1,0,4], [1,1,4], [2,1,4], [2,0,4]]);
  const mesh = roofRings => ringPanels({ roofRings, datum: 185, faces: [] }, true)
    .map(t => JSON.stringify(t.points)).sort();
  const result = mesh([slope, step]);
  expect(result).toHaveLength(4);
  expect(mesh([step, slope])).toEqual(result);
  expect(() => mesh([slope, step, step])).toThrow(/Dvojí/);
  const crossing = panel([[1,0,4], [1,1,2], [2,1,2], [2,0,4]]);
  expect(() => mesh([slope, crossing])).toThrow(/Křížení/);
});

it('D126 změní dělení pouze na připnutém celém prstenci bez otvoru', () => {
  const panel = points => [points.map(([x, y]) => [-744000 + x, -1042700 + y, 210])];
  const outer = panel([[0,0], [0,6], [6,6], [6,0]]);
  const next = panel([[6,0], [6,6], [9,6], [9,0]]);
  const court = [...outer, ...panel([[2,2], [4,2], [4,4], [2,4]])];
  const digest = rings => createHash('sha256').update(JSON.stringify(rings)).digest('hex');
  const hash = digest(outer);
  const mesh = (roofRings, ids = [hash]) =>
    ringPanels({ roofRings, datum: 185, faces: [] }, true, ids).map(t => JSON.stringify(t.points)).sort();
  const result = mesh([outer, next]);
  expect(result).toHaveLength(4);
  expect(mesh([next, outer])).toEqual(result);
  expect(() => mesh([next])).toThrow(/Chybí/);
  expect(() => mesh([outer], [hash, hash])).toThrow();
  expect(() => mesh([court], [digest(court)])).toThrow();
});

it('D129 váže orientované cykly na desku i s otvorem a oběma výškami stupně', () => {
  const panel = (h, points) => points.map(([x, y]) => [-744000 + x, -1042700 + y, h]);
  const outer = panel(210, [[0,0], [0,6], [6,6], [6,0]]);
  const hole = panel(210, [[2,2], [4,2], [4,4], [2,4]]);
  const step = panel(212, [[6,0], [6,6], [9,6], [9,0]]);
  const court = [outer, hole];
  const stamp = cycleStamp([court, [step]]);
  const mesh = roofRings => ringPanels({ roofRings, datum: 185, faces: [] }, true, [], stamp)
    .map(t => JSON.stringify(t.points)).sort();
  const result = mesh([court, [step]]);
  expect(result).toHaveLength(10);
  expect(mesh([[step], court])).toEqual(result);
  expect(cycleStamp([[outer.slice(1).concat([outer[0]]), hole], [step]])).toBe(stamp);
  expect(() => mesh([[outer], [step]])).toThrow(/hranice/);
  expect(() => mesh([court, [step.map(([x,y]) => [x,y,210])]])).toThrow(/hranice/);
  expect(() => mesh([court, [[[...step[0].slice(0, 2), 212.001], ...step.slice(1)]]])).toThrow(/hranice/);
  expect(() => mesh([[outer, [outer[0], ...hole]], [step]])).toThrow(/uzel/);
  expect(() => mesh([court, [step], [step]])).toThrow(/hranice/);
});
