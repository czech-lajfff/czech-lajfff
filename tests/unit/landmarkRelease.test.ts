// Podrobné památky Ultra po nahrání na grafickou kartu uvolní data z paměti (docs/perf/pamet-ultra.md).
import { DataArrayTexture, Group, Matrix4, type BufferAttribute, type Mesh } from 'three';
import { expect, it } from 'vitest';
import { isReleased } from '../../src/render/releaseBatch';
import { LandmarkField } from '../../src/world/ultra/landmarks/landmarkField';
import type { PackedGeometry, PackedModel } from '../../src/world/ultra/landmarks/mason';
import type { Hands } from '../../src/world/ultra/landmarks/runs';

const triangle = (): PackedGeometry => ({
  position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normal: new Int8Array(12), color: new Uint8Array(12), aSurf: new Uint8Array(12), aKind: new Uint8Array(12), aTex: new Float32Array(6), index: new Uint16Array([0, 1, 2]),
});

it('památka uvolní všechny díly kromě ručiček hodin, ty se dál přepisují', () => {
  const part = (name: string) => ({ name, matrix: new Matrix4().toArray(), geometry: triangle() });
  const model: PackedModel = { base: triangle(), fine: triangle(), far: triangle(), parts: [part('hour0'), part('minute0'), part('kyvadlo')], triangles: 6 };
  const live = { key: 'hus', at: { entry: { matrix: new Matrix4(), parts: new Map() }, origin: 0 }, group: null as Group | null, parts: [], hands: null as Hands | null };
  const field = Object.assign(Object.create(LandmarkField.prototype), { root: new Group(), textures: { color: new DataArrayTexture(), detail: new DataArrayTexture(), means: [] } });
  field.assemble(live, model);
  const meshes: Mesh[] = [];
  live.group!.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
  expect(meshes).toHaveLength(5);
  const all = (m: Mesh) => [...Object.values(m.geometry.attributes), m.geometry.index!] as BufferAttribute[];
  for (const a of meshes.flatMap(all)) a.onUploadCallback();
  expect(meshes.filter((m) => !all(m).every(isReleased))).toEqual([live.hands!.mesh]);
  const position = live.hands!.mesh.geometry.getAttribute('position'), before = [...position.array];
  live.hands!.set(15.5);
  expect([...position.array]).not.toEqual(before);
  expect(() => meshes.find((m) => m !== live.hands!.mesh)!.geometry.getAttribute('position').getX(0)).toThrow('ultra:hus.position');
});
