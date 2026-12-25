import { describe, expect, it } from 'vitest';
import { towardRoad, wasteAccessPoints, type WasteAccess } from '../../src/activities/wasteAccess';

const anchor = [10, 20, 0];
const nearby = [13, 20, 0];
const other = [20, 20, 0];
const checked: WasteAccess = {
  anchor: { x: 10, z: 20 },
  foot: { x: 10, z: 21 },
  drive: { x: 10, z: 24 },
  way: 8,
};

describe('napojení ověřených stanovišť svozu', () => {
  it('použije jediný ověřený cíl místo shodných a blízkých bodů OSM', () => {
    const points = wasteAccessPoints([nearby, anchor, anchor, other], [checked, checked]);
    expect(points).toEqual([
      { id: '10:20', foot: checked.foot, drive: checked.drive, way: 8 },
      { id: '20:20', foot: { x: 20, z: 21.55 }, drive: { x: 20, z: 20 } },
    ]);
  });

  it('při chybějící kotvě nepřidá nové stanoviště ani nevymaže jiné v okolí', () => {
    expect(wasteAccessPoints([nearby], [checked])).toEqual(wasteAccessPoints([nearby], []));
    expect(wasteAccessPoints([], [checked])).toEqual([]);
  });

  it.each([{ foot: undefined }, { drive: undefined }, { way: undefined }, { way: 0 }, { drive: { x: NaN, z: 20 } }])(
    'při nedoloženém přístupu ponechá původní neověřený kandidát (%j)',
    (bad) => {
      expect(wasteAccessPoints([anchor, nearby], [{ ...checked, ...bad }])).toEqual(wasteAccessPoints([anchor, nearby], []));
    },
  );

  it('nádoba stojí na straně k ulici, u samé vozovky na druhé', () => {
    const at = { x: 0, z: 0 }, wall = { x: 0, z: -1.5 };
    expect(towardRoad(wall, at, { x: 1, z: 6 })).toEqual({ x: 0, z: 1.5 });
    expect(towardRoad({ x: 0, z: 1.5 }, at, { x: 1, z: 6 })).toEqual({ x: 0, z: 1.5 });
    expect(towardRoad(wall, at, { x: 0, z: 2.5 })).toBe(wall);
  });
});
