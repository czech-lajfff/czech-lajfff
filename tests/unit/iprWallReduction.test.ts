import { Matrix4, OrthographicCamera, PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import { packBuildingStrips, stripCuller } from '../../src/world/buildingStrips';
import { IprWallReduction } from '../../src/world/iprWallReduction';
import { hiddenCapEnd, packRoofCaps } from '../../src/world/roofCapRange';

function sample(indexType: Uint16ArrayConstructor | Uint32ArrayConstructor, copies = 1) {
  const pos = Float32Array.of(
    0, 7, 0, 0, 7, 1, 1, 7, 0, // původní vodorovná střecha
    0, 0, 0, 0, 5, 0, 2, 5, 0, // běžná fasáda
    0, 9, 0, 0, 9, 1, 1, 9, 0, 1, 9.000001, 0, // kryt IPR a téměř vodorovný svah
    0, 0, 80, 0, 5, 80, 1, 5, 80, // stěna mimo pohled
    0, 0, 0, 0, 8, 0, 1, 8, 0, // stěna v pohledu
    40, 0, 0, 40, 5, 0, 45, 5, 0, // druhá běžná fasáda
  );
  const rest = Array.from({ length: copies }, () => [16, 17, 18]).flat();
  const idx = Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8, 6, 8, 7, 6, 7, 9, 10, 11, 12, 13, 14, 15, ...rest, 5, 4, 3);
  const caps = [{ start: 0, end: 3, y: 7 }];
  const walls = new IprWallReduction();
  walls.add({ pos, idx, caps, i: 21, v: 16 }, 6, 6);
  const { packed, levels } = packRoofCaps(new indexType(idx), caps);
  const g: GeoArrays = {
    position: pos, index: packed, capLevels: levels, sphere: [0, 0, 0, 100],
    normal: new Float32Array(pos.length), color: new Uint8Array(pos.length),
    extra: Float32Array.from({ length: pos.length / 3 * 4 }, (_, i) => i / 3),
    detail: { start: idx.length - 3, box: [0, 0, 0, 45, 9, 80] },
  };
  return { idx, walls, g };
}

function triangles(index: GeoArrays['index']) {
  return Array.from({ length: index.length / 3 }, (_, i) => index.slice(i * 3, i * 3 + 3).join()).sort();
}

it.each([Uint16Array, Uint32Array])('zachová celé orientované trojice, atributy a příponu říms (%s)', Type => {
  const { walls, g, idx } = sample(Type, 512);
  const before = structuredClone(g);
  const strips = walls.pack(g, 0, 0)!;
  expect({ ...g, index: before.index }).toEqual(before);
  expect(triangles(g.index)).toEqual(triangles(idx));
  expect([...g.index.slice(-3)]).toEqual([5, 4, 3]);
  expect(g.capLevels).toEqual([{ y: 9, end: 3 }, { y: 7, end: 6 }]);
  expect([...g.index.slice(0, 6)]).toEqual([6, 7, 8, 0, 1, 2]);
  let cursor = 6;
  for (const s of strips) {
    expect(s.start).toBe(cursor);
    const points = Array.from(g.index.slice(s.start, s.end));
    for (let k = 0; k < 3; k++) {
      const values = points.map(v => g.position[v * 3 + k]);
      expect([s.min[k], s.max[k]]).toEqual([Math.min(...values), Math.max(...values)]);
    }
    cursor = s.end;
  }
  expect(cursor).toBe(g.detail!.start);
});

it('zdola přeskočí oba kryty a vzdálenou zeď, ale ne rub, svah, římsu ani bližší zeď', () => {
  const { walls, g } = sample(Uint16Array);
  const trim = stripCuller(walls.pack(g, 0, 0)!);
  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const start = hiddenCapEnd(g.capLevels!, 0);
  const range = { start, count: g.index.length - start };
  trim(camera, new Matrix4(), range);
  expect(range).toEqual({ start: 9, count: g.index.length - 9 });
  expect([...g.index.slice(6, 9)]).toEqual([10, 11, 12]);
  // Pohled na oba kryty shora: žádný z nich nesmí zakrýt ořez pásů.
  expect(hiddenCapEnd(g.capLevels!, 10)).toBe(0);
  const full = { start: 0, count: g.index.length };
  trim(camera, new Matrix4(), full);
  expect(full.start).toBe(0);
  // Tatáž zeď je v záběru stínové kamery.
  const light = new OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
  light.position.z = 100;
  light.updateMatrixWorld();
  const shadow = { start, count: g.detail!.start - start };
  trim(light, new Matrix4(), shadow);
  expect(shadow.start).toBe(start);
});

it('bez IPR použije původní pásy beze změny', () => {
  const { g } = sample(Uint16Array, 512);
  const original = structuredClone(g);
  expect(new IprWallReduction().pack(g, 0, 0)).toEqual(packBuildingStrips(original));
  expect(g).toEqual(original);
});

it('po ořezu všech pásů IPR zachová i krátký nečleněný zbytek běžných stěn', () => {
  const { walls, g, idx } = sample(Uint16Array);
  const strips = walls.pack(g, 0, 0)!;
  const start = strips.at(-1)!.end;
  expect([...g.index.slice(start, g.detail!.start)]).toEqual([3, 4, 5, 16, 17, 18]);
  expect(triangles(g.index)).toEqual(triangles(idx));

  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  camera.position.set(45, 2, 5);
  camera.updateMatrixWorld();
  const first = hiddenCapEnd(g.capLevels!, camera.position.y);
  const range = { start: first, count: g.detail!.start - first };
  stripCuller(strips)(camera, new Matrix4(), range);
  expect(range).toEqual({ start, count: 6 });
});
