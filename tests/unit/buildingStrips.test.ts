import { expect, it } from 'vitest';
import { Matrix4, OrthographicCamera, PerspectiveCamera } from 'three';
import { packBuildingStrips, stripCuller } from '../../src/world/buildingStrips';

function strips(wide = false) {
  const position: number[] = [];
  for (const x of [70, 0, -70]) position.push(x, 0, 0, x + 1, 0, 0, wide && x === -70 ? 2 : x, 1, 0);
  const index = Uint16Array.from([1, 2, 0, ...Array.from({ length: 200 }, () => [0,1,2,3,4,5,6,7,8]).flat(), 2, 1, 0]);
  const g: Parameters<typeof packBuildingStrips>[0] = {
    position: Float32Array.from(position), index, sphere: [0, 0, 0, 80],
    capLevels: [{ y: 1, end: 3 }], detail: { start: 1803, box: [] },
  };
  const spans = packBuildingStrips(g)!;
  return { index, spans, trim: stripCuller(spans) };
}

it('přeskupí jen těla domů a zachová orientaci, počty i oba konce indexu', () => {
  const { index, spans } = strips();
  expect(spans.map(s => [s.start, s.end])).toEqual([[3,603],[603,1203],[1203,1803]]);
  expect([...index.slice(0,3)]).toEqual([1,2,0]);
  expect([...index.slice(-3)]).toEqual([2,1,0]);
  for (const [i, span] of spans.entries()) {
    const v = 6 - 3*i;
    expect([...index.slice(span.start, span.end)]).toEqual(Array.from({ length: 200 }, () => [v,v+1,v+2]).flat());
  }
});

it('ořízne jen neviditelné konce a chrání viditelné střechy i římsy', () => {
  const { trim } = strips();
  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const visible = (start: number, end: number) => {
    const range = { start, count: end - start };
    trim(camera, new Matrix4(), range);
    return [range.start, range.start + range.count];
  };
  expect(visible(3,1803)).toEqual([603,1203]);
  expect(visible(0,1803)).toEqual([0,1203]);
  expect(visible(3,1806)).toEqual([603,1806]);
  expect(visible(0,1806)).toEqual([0,1806]);
  camera.position.x = 300;
  camera.updateMatrixWorld();
  expect(visible(3,1803)).toEqual([1803,1803]);
});

it('ověří i vyčnívající vrchol ve stínové kameře a respektuje transformaci domu', () => {
  const { trim } = strips(true);
  const light = new OrthographicCamera(-4, 4, 4, -4, 0.1, 100);
  light.position.z = 10;
  light.updateMatrixWorld();
  const range = { start: 3, count: 1800 };
  trim(light, new Matrix4(), range);
  expect(range).toEqual({ start: 3, count: 1200 });
  range.count = 1800;
  trim(light, new Matrix4().makeTranslation(-70, 0, 0), range);
  expect(range).toEqual({ start: 1203, count: 600 });
});

it('D165 vyžaduje stejnou vylučující rovinu pro celý líc a chrání oba konce mimo pásy', () => {
  const c = new OrthographicCamera(-1, 1, 1, -1, .1, 10);
  const world = new Matrix4();
  const mesh = {
    position: Float32Array.of(3, 0, -1, 2, 1, -1, 2, 0, -1, -2, 0, -1, 0, -2, -1),
    index: Uint16Array.of(0, 1, 2, 0, 1, 2, 0, 3, 4, 0, 1, 2, 0, 1, 2),
  };
  const trim = stripCuller([{ start: 3, end: 12, min: [-2, -2, -1], max: [3, 1, -1] }]);
  function result(start: number, count: number) {
    const range = { start, count };
    trim(c, world, range, false, mesh);
    return range;
  }
  expect(result(3, 9)).toEqual({ start: 6, count: 3 });
  expect(result(0, 12)).toEqual({ start: 0, count: 9 });
  expect(result(3, 12)).toEqual({ start: 6, count: 9 });
  mesh.position[6] = 1.1;
  expect(result(3, 9)).toEqual({ start: 3, count: 9 });
  mesh.position[6] = NaN;
  expect(result(3, 9)).toEqual({ start: 3, count: 9 });
  mesh.position[6] = 2;
  world.makeTranslation(-1, 0, 0);
  expect(result(3, 9)).toEqual({ start: 3, count: 9 });
});

it('D165 omezuje práci na obou koncích a při stínu ponechá původní ořez', () => {
  const mesh = { position: Float32Array.of(2, 0, -2, 3, 0, -2, 3, 1, -2),
    index: Uint16Array.from({ length: 600 }, (_, i) => i % 3) };
  const c = new OrthographicCamera(-1, 1, 1, -1, .1, 10);
  const spans = [0, 300].map(start => ({ start, end: start + 300,
    min: [0, 0, -2] as [number, number, number], max: [3, 1, -2] as [number, number, number] }));
  const trim = stripCuller(spans, 300);
  const range = { start: 0, count: 600 };
  trim(c, new Matrix4(), range);
  expect(range).toEqual({ start: 0, count: 600 });
  trim(c, new Matrix4(), range, true, mesh);
  expect(range).toEqual({ start: 444, count: 12 });
});

it('D165 nerozhoduje podle samotné hloubky', () => {
  const mesh = { position: Float32Array.of(0, 0, -11, 0, 1, -11, 1, 0, -11),
    index: Uint16Array.of(0, 1, 2) };
  const c = new OrthographicCamera(-1, 1, 1, -1, .1, 10);
  const trim = stripCuller([{ start: 0, end: 3, min: [0, 0, -11], max: [1, 1, -1] }]);
  const range = { start: 0, count: 3 };
  trim(c, new Matrix4(), range, false, mesh);
  expect(range).toEqual({ start: 0, count: 3 });
});
