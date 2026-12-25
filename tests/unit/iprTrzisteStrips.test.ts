import { backBandClassifier, packBackBands } from '../../src/world/iprBackBands';
import { Matrix4, OrthographicCamera, PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import { stripCuller } from '../../src/world/buildingStrips';
import { behindTrzisteEast, packBoundary, packTrzisteEast, packTrzisteStrips } from '../../src/world/iprTrzisteStrips';
import { hiddenCapEnd } from '../../src/world/roofCapRange';

function sample(Type: Uint16ArrayConstructor | Uint32ArrayConstructor): GeoArrays {
  const cap = (y: number) => [0, y, 0, 0, y, 1, 1, y, 0];
  const position = Float32Array.of(
    ...cap(12), ...cap(10), ...cap(8), ...cap(2),
    80, 0, 0, 81, 0, 0, 80, 6, 0,
    -80, 0, 0, -79, 0, 0, -80, 6, 0,
    -80, 0, 0, 1, 0, 0, 1, 6, 0, // přesah přes několik pásů
    0, 2, 1, 1, 2, 1, 1, 3, 1,
  );
  return {
    position, sphere: [0, 6, 0, 90], normal: new Float32Array(position.length),
    color: new Uint8Array(position.length), extra: Float32Array.from({ length: 96 }, (_, i) => i),
    index: new Type([0,1,2, 3,4,5, 6,7,8, 9,10,11, 12,13,14, 15,16,17, 18,19,20, 15,16,17, 21,22,23]),
    capLevels: [12, 10, 8, 2].map((y, i) => ({ y, end: 3 * (i + 1) })),
    detail: { start: 24, box: [0, 2, 1, 1, 3, 1] },
  };
}

function triangles(index: GeoArrays['index']) {
  return Array.from({ length: index.length / 3 }, (_, i) => index.slice(3*i, 3*i+3).join()).sort();
}

it.each([Uint16Array, Uint32Array])('ve všech kvadrantech zachová orientované trojice včetně násobností (%s)', Type => {
  for (let q = 0; q < 4; q++) {
    const g = sample(Type), before = structuredClone(g);
    const strips = packTrzisteStrips(g, q)!;
    expect({ ...g, index: before.index, capLevels: before.capLevels }).toEqual(before);
    expect(triangles(g.index)).toEqual(triangles(before.index));
    expect(g.capLevels).toEqual(before.capLevels!.slice(0, 3));
    expect(g.index.slice(0, 9)).toEqual(before.index.slice(0, 9));
    expect(g.index.slice(24)).toEqual(before.index.slice(24));
    let cursor = 9;
    for (const s of strips) {
      expect(s.start).toBe(cursor);
      const vertices = Array.from(g.index.slice(s.start, s.end));
      for (let axis = 0; axis < 3; axis++) {
        const coords = vertices.map(v => g.position[v * 3 + axis]);
        expect([s.min[axis], s.max[axis]]).toEqual([Math.min(...coords), Math.max(...coords)]);
      }
      cursor = s.end;
    }
    expect(cursor).toBe(g.detail!.start);
  }
});

it('ořízne krajní stěny i s viditelným nízkým krytem, ale zachová přesah a samostatný výběr pro stín', () => {
  const g = sample(Uint16Array);
  const trim = stripCuller(packTrzisteStrips(g, 0)!);
  const camera = new PerspectiveCamera(60, 1, .1, 200);
  camera.position.set(0, 4, 10);
  camera.updateMatrixWorld();
  const start = hiddenCapEnd(g.capLevels!, camera.position.y);
  const range = { start, count: g.detail!.start - start };
  trim(camera, new Matrix4(), range);
  expect(triangles(g.index.slice(range.start, range.start + range.count))).toEqual(['18,19,20', '9,10,11']);

  const light = new OrthographicCamera(-4, 4, 4, -4, .1, 200);
  light.position.set(-80, 10, 10);
  light.lookAt(-80, 3, 0);
  light.updateMatrixWorld();
  const shadow = { start, count: g.detail!.start - start };
  trim(light, new Matrix4(), shadow);
  expect(shadow.start).toBe(start);
  expect(triangles(g.index.slice(shadow.start, shadow.start + shadow.count))).toContain('15,16,17');
});

it('jediný kryt přesune celý, i když jde o více trojúhelníků a chybí římsy', () => {
  const g = sample(Uint16Array);
  g.index = Uint16Array.of(0, 1, 2, 0, 1, 2);
  g.capLevels = [{ y: 12, end: 6 }];
  delete g.detail;
  const strips = packTrzisteStrips(g, 1)!;
  expect(g.capLevels).toEqual([]);
  expect(strips).toMatchObject([{ start: 0, end: 6 }]);
  expect([...g.index]).toEqual([0, 1, 2, 0, 1, 2]);
});

it.each([
  ['D110', -1250, (g: GeoArrays) => packBoundary(g, 1, [-1375, 0, 125, 125], 1, 1 / 8, 32)],
  ['D111 Q1', -1275, (g: GeoArrays) => packTrzisteEast(g, 1)],
  ['D122 Q3', -1287.5, (g: GeoArrays) => packTrzisteEast(g, 3)],
] as const)('Tržiště %s ponechá tečný líc, téměř tečný líc i obrácenou kopii v běžných pásech', (_, edge, pack) => {
  const g = sample(Uint16Array);
  const wall = (x: number) => [x, 0, 0, x, 10, 0, x, 0, 10];
  g.position = Float32Array.of(...wall(edge), ...wall(edge + .01), ...wall(-1100));
  g.index = Uint16Array.of(0,1,2, 3,4,5, 6,7,8, 8,7,6, 6,7,8);
  g.detail = undefined;
  g.capLevels = undefined;
  pack(g);
  expect(g.backFaceEnd).toBe(6);
  expect(triangles(g.index.slice(0, g.backFaceEnd))).toEqual(['6,7,8', '6,7,8']);
  expect(triangles(g.index.slice(g.backFaceEnd))).toEqual(['0,1,2', '3,4,5', '8,7,6']);
});

it('mimo ověřenou perspektivu a světový prostor odvrácené líce nevynechá', () => {
  const camera = new PerspectiveCamera(60, 1, .1, 2000), world = new Matrix4();
  camera.position.set(-1250, 30, 0);
  camera.updateMatrixWorld();
  const box = [-1375, 0, 125, 125] as const;
  expect(behindTrzisteEast(camera, world)).toBe(false);
  expect(behindTrzisteEast(camera, world, box)).toBe(true);
  expect(behindTrzisteEast(camera, new Matrix4().makeTranslation(-1, 0, 0), box)).toBe(false);
  expect(behindTrzisteEast(new OrthographicCamera(), world, box)).toBe(false);
  camera.projectionMatrix.elements[0] *= -1;
  expect(behindTrzisteEast(camera, world, box)).toBe(false);
  camera.updateProjectionMatrix();
  camera.scale.x = -1;
  camera.updateMatrixWorld();
  expect(behindTrzisteEast(camera, world, box)).toBe(false);
});

it.each([Uint16Array, Uint32Array])('D172 váže konec předpony na celé bezpečné pásmo (%s)', Type => {
  const box = [0, 0, 1, 1] as const;
  const triangle = (y: number) => [-8,y,-8, -8,y,8, 8,y,-8];
  const position = Float32Array.of(...triangle(96), ...triangle(20), ...triangle(44), ...triangle(8.01),
    ...triangle(20), ...triangle(20), 0,50,0, .001,50,0, 0,50,-.001);
  const index = new Type([0,1,2, 3,4,5, 6,7,8, 9,10,11, 12,14,13, 18,19,20, 3,4,5, 15,16,17]);
  const g: GeoArrays = {
    ...sample(Type), position, index, capLevels: undefined, backFaceBox: box, backFaceEnd: 3,
    detail: { start: 21, box: [-8,20,-8,8,20,8] },
    strips: [{ start: 0, end: 3, min: [-8,96,-8], max: [8,96,8] },
      { start: 3, end: 21, min: [-8,8,-8], max: [8,50,8] }],
  };
  const band = backBandClassifier(g, box);
  expect([0, 3, 6, 9, 12, 15].map(band)).toEqual([8, 2, 5, 0, 0, 0]);
  const before = index.slice();
  packBackBands(g);
  expect(g.backBands).toEqual([{ y: 40, end: 6 }, { y: 16, end: 12 }]);
  expect(triangles(index)).toEqual(triangles(before));
  expect(index.slice(21)).toEqual(before.slice(21));
  const trim = stripCuller(g.strips!, g.backFaceEnd, g.backBands);
  const camera = new PerspectiveCamera(175, 1, .1, 500);
  const world = new Matrix4();
  const packed = index.slice();
  for (const [y, end] of [[16,12], [16.0001,6], [40,6], [40.0001,3], [64,3], [64.0001,0], [0,12], [-.001,0]]) {
    camera.position.set(0, y, 0);
    camera.lookAt(0, y, -10);
    camera.updateMatrixWorld();
    for (const enabled of [false, true]) {
      const r = { start: 0, count: 21 };
      trim(camera, world, r, enabled && behindTrzisteEast(camera, world, box));
      expect(r.start).toBe(enabled ? end : 0);
      expect(index).toEqual(packed);
    }
  }
});
