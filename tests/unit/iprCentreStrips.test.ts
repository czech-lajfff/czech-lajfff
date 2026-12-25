import { Matrix4, OrthographicCamera, PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { stripCuller } from '../../src/world/buildingStrips';
import { packCentreStrips } from '../../src/world/iprCentreStrips';
import { hiddenCapEnd } from '../../src/world/roofCapRange';

function block(Words: Uint16ArrayConstructor | Uint32ArrayConstructor, overhang = false) {
  const position = Float32Array.from([
    -1, 10, 59, 0, 10, 61, 1, 10, 59, // vysoké střechy
    -1, 0, -61, 0, 0, -59, 1, 0, -61, // nízká střecha
    -1, 0, 60, 1, 0, 60, 0, 2, 60,
    -1, 0, -60, 1, 0, -60, 0, 2, overhang ? 5 : -60,
  ]);
  const body = Array.from({ length: 128 }, () => [6,7,8, 9,10,11, 8,7,6, 11,10,9]).flat();
  const index = new Words([...Array.from({ length: 15 }, () => [0,1,2]).flat(), 3,4,5, ...body, 7,8,6]);
  return {
    position, index, sphere: [0, 0, 0, 70] as [number, number, number, number],
    capLevels: [{ y: 10, end: 45 }, { y: 0, end: 48 }],
    detail: { start: index.length - 3, box: [] },
  };
}

function triangles(index: Uint16Array | Uint32Array) {
  const result = [];
  for (let i = 0; i < index.length; i += 3) result.push(index.subarray(i, i + 3).join());
  return result.sort();
}

it.each([undefined, 'south', 'north'] as const)('řazení %s zachová orientované trojice včetně obou vinutí a násobností, vrcholy, vysoké střechy a detaily', from => {
  for (const Words of [Uint16Array, Uint32Array]) {
    const g = block(Words), original = g.index.slice(), vertices = g.position.slice();
    const spans = packCentreStrips(g, from)!;
    expect(g.position).toEqual(vertices);
    expect(triangles(g.index)).toEqual(triangles(original));
    expect(g.capLevels).toEqual([{ y: 10, end: 45 }]);
    expect(g.index.slice(0, 45)).toEqual(original.slice(0, 45));
    expect(g.index.slice(-3)).toEqual(original.slice(-3));
    let cursor = 45;
    for (const span of spans) {
      expect(span.start).toBe(cursor);
      expect(span.end % 3).toBe(0);
      for (let axis = 0; axis < 3; axis++) {
        const coords = Array.from(g.index.subarray(cursor, span.end), i => g.position[3*i + axis]);
        expect(span.min[axis]).toBe(Math.min(...coords));
        expect(span.max[axis]).toBe(Math.max(...coords));
      }
      cursor = span.end;
    }
    expect(cursor).toBe(g.detail.start);
  }
});

it('po otočení obnoví opačný konec včetně nízké střechy a chrání aktivní příponu i předponu', () => {
  const g = block(Uint16Array);
  const trim = stripCuller(packCentreStrips(g)!);
  const eye = new PerspectiveCamera(60, 1, .1, 100);
  const visible = (direction: number, y = 1, end = g.detail.start) => {
    eye.position.y = y;
    eye.lookAt(0, y, direction);
    eye.updateMatrixWorld();
    const start = hiddenCapEnd(g.capLevels, y);
    const range = { start, count: end - start };
    trim(eye, new Matrix4(), range);
    return [range.start, range.start + range.count];
  };
  const south = 48 + 256 * 3;
  expect(visible(1)).toEqual([south, g.detail.start]);
  expect(visible(-1)).toEqual([45, south]);
  expect(visible(-1, 1, g.index.length)).toEqual([45, g.index.length]);
  expect(visible(1, 11)).toEqual([0, g.detail.start]);
  expect(visible(1)).toEqual([south, g.detail.start]);
});

it('nevynechá přesahující vrchol ani při těžišti mimo stínovou kameru', () => {
  const g = block(Uint32Array, true);
  const trim = stripCuller(packCentreStrips(g)!);
  const light = new OrthographicCamera(-2, 2, 2, -2, .1, 10);
  light.lookAt(0, 0, 1);
  light.updateMatrixWorld();
  const range = { start: 45, count: g.detail.start - 45 };
  trim(light, new Matrix4(), range);
  expect(range).toEqual({ start: 48, count: 256 * 3 });
});

it('pásy u západní hranice zachovají přesah i ve stínu při pohledu z obou stran', () => {
  const g = block(Uint32Array, true);
  // Otočíme zkušební řadu podél osy X, stejně jako pásy u Rytířské.
  for (let i = 0; i < g.position.length; i += 3) {
    const z = g.position[i + 2];
    g.position[i + 2] = -g.position[i];
    g.position[i] = z;
  }
  const trim = stripCuller(packCentreStrips(g, 'south')!);
  const light = new OrthographicCamera(-2, 2, 2, -2, .1, 10);
  for (const sign of [-1, 1]) {
    light.lookAt(sign, 0, 0);
    light.updateMatrixWorld();
    const range = { start: 45, count: g.detail.start - 45 };
    trim(light, new Matrix4(), range);
    // Pouze dvě vinutí trojúhelníku s vrcholem přes hranici, ve všech kopiích.
    expect(range).toEqual({ start: 48, count: 256 * 3 });
  }
});
