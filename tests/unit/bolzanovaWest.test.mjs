import { describe, expect, it } from 'vitest';
import { heights, seamSections, sourceSections, wallHits } from '../../tools/ipr-3d/bolzanova-west.mjs';

function source(id, side, bottom, top) {
  const a = [0, bottom, 0], b = [0, top, 2];
  return [
    { id, record: id * 10, type: 'Strecha', rings: [[a, b, [side, 8, 1]]] },
    { id, record: id * 10 + 1, type: 'Stena', rings: [[b, a, [0, 0, 0], [0, 0, 2]]] },
  ];
}
const left = source(1, -1, 8, 9), right = source(2, 1, 9, 7);
const shared = records => sourceSections(records, [1, 2]);

describe('Původní hrana PolygonZ', () => {
  it('srovnává střechy, ne jejich výšky nad patou; zachová i změnu znaménka', () => {
    expect(shared([...right, ...left])).toEqual([{
      roofs: [10, 20], walls: [11, 21], ends: [
        { xz: [0, 0], y: [8, 9], delta: 1 }, { xz: [0, 2], y: [9, 7], delta: -2 },
      ],
    }]);
  });
  it('nezávisí na směru prstence', () => {
    const reversed = { ...right[0], rings: [[...right[0].rings[0]].reverse()] };
    expect(shared([...left, reversed, right[1]])).toEqual(shared([...left, ...right]));
  });
  it('odmítne chybějící nebo výškově jinou hranu stěny', () => {
    expect(shared([...left, right[0]])).toEqual([]);
    expect(shared([...left, right[0], source(2, 1, 9, 7.001)[1]])).toEqual([]);
  });
  it('nepotvrdí dvě desky na téže straně ani dvojí nárok', () => {
    expect(shared([...left, ...source(2, -1, 9, 7)])).toEqual([]);
    for (const duplicate of right) expect(shared([...left, ...right, duplicate])).toEqual([]);
    expect(() => sourceSections(left, [1, 1])).toThrow('různé');
  });
});

const triangle = (side, a, b, y = 10) => [[0, 10, a], [0, y, b], [side, 10, (a + b) / 2]];
const west = [triangle(-1, 0, 2)];
const east = [triangle(1, 0, 1), triangle(1, 1, 2)];
const cut = (a, b) => seamSections(a, b, 0, [0, 2]);

describe('Řez mezi díly jedné střechy', () => {
  it('rozdělí delší hranu podle protějšího LOD, střílí jen do vlastního dílu', () => {
    const sections = cut(west, east);
    expect(sections.map(s => [s.length, s.max])).toEqual([[1, 0], [1, 0]]);
    for (const s of sections) expect(s.rays).toEqual([[10], [10]]);
  });
  it('zachytí rozdíl na konci, ne jen uprostřed', () => {
    expect(cut(west, [triangle(1, 0, 2, 12)])[0].max).toBe(2);
  });
  it('zahrne i desku protínající osu bez vrcholu na ní', () => {
    const t = [[[-1, 5, 0], [-1, 7, 4], [1, 9, 0]]];
    expect(cut(t, t)[0].ends).toEqual([{ z: 0, y: [[7], [7]] }, { z: 2, y: [[8], [8]] }]);
  });
  it('protilehlý směr společné hrany nevytvoří falešný překryv', () => {
    const a = [-1, 10, 0], b = [2, 10, 2];
    const t = [[a, b, [2, 10, 0]], [b, a, [-1, 10, 2]]];
    expect(cut(t, t).map(s => s.max)).toEqual([0, 0]);
  });
  it('neměří shodu nad chybějící stranou, prázdným úsekem ani dvěma západními díly', () => {
    for (const pair of [[west, []], [[], east], [[], []], [west, west]]) {
      expect(cut(...pair).every(s => s.max === null)).toBe(true);
    }
    expect(cut(west, east.slice(1)).map(s => s.max)).toEqual([null, 0]);
    expect(() => seamSections([], [], 0, [1, 1])).toThrow('Prázdný');
  });
  it('nepřijme ani stejnou výšku dvou překrývajících se desek', () => {
    expect(cut([...west, ...west], east).every(s => s.max === null)).toBe(true);
    expect(heights([...west, triangle(-1, 0, 2, 12)], [-.5, 1])).toEqual([10, 10.5]);
  });
});

describe('Vodorovné paprsky', () => {
  const mesh = { position: Float32Array.of(0, 0, 0, 0, 2, 0, 0, 0, 2), index: [0, 1, 2] };
  it('rozliší líc, rub a dvojí zásah', () => {
    const shoot = meshes => wallHits(meshes, [0, .5, .5], [1, 0]);
    expect(shoot([mesh])).toEqual([{ front: 0, all: 1 }, { front: 1, all: 1 }]);
    expect(shoot([mesh, { ...mesh, index: [0, 2, 1] }])).toEqual([{ front: 1, all: 2 }, { front: 1, all: 2 }]);
  });
  it('nepočítá vzdálenou zeď za otvorem', () => {
    expect(wallHits([mesh], [-.001, .5, .5], [1, 0])).toEqual([{ front: 0, all: 0 }, { front: 0, all: 0 }]);
  });
});
