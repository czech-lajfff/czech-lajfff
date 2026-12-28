import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ColorBatch, packGeometry, setNormal, withBatchColors } from '../../src/world/colorBatch';
import { HalfArray, toHalf } from '../../src/world/halfArray';

const triangle = (color: number[]): THREE.BufferGeometry => new THREE.BufferGeometry()
  .setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  .setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  .setAttribute('color', new THREE.Float32BufferAttribute([...color, ...color, ...color], 3));

/** hodnota barvy; v `HalfArray` leží bity polovičního čísla */
const read = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, c: number): number =>
  a.array instanceof HalfArray ? THREE.DataUtils.fromHalfFloat(a.getComponent(i, c)) : a.getComponent(i, c);

describe('formát vrcholů barevné dávky', () => {

  it('normála má čtyři bajty a barva drží záporné hodnoty, hodnoty nad 1 i tmavé odstíny', () => {
    const g = packGeometry(triangle([-0.25, 4.5, 0.0031]));
    const { normal, color } = g.attributes;
    expect([normal.array.constructor, normal.itemSize, normal.normalized]).toEqual([Int8Array, 4, true]);
    expect([normal.getX(0), normal.getY(0), normal.getZ(0)]).toEqual([0, 0, 1]);
    expect(color.itemSize).toBe(4);
    expect(read(color, 0, 0)).toBe(-0.25);
    expect(read(color, 0, 1)).toBe(4.5);
    expect(Math.abs(read(color, 0, 2) - 0.0031)).toBeLessThan(0.0031 / 1000);
    expect(read(color, 0, 3)).toBe(1);
    const bytes = ['position', 'normal', 'color'].reduce((s, n) => s + g.attributes[n].itemSize * (g.attributes[n].array as Float32Array).BYTES_PER_ELEMENT, 0);
    expect(bytes).toBe(24);
  });

  it.skipIf(typeof (globalThis as { Float16Array?: unknown }).Float16Array !== 'function')('toHalf dává stejné bity jako Float16Array', () => {
    const Half = (globalThis as unknown as { Float16Array: new (n: number) => Float32Array }).Float16Array;
    const half = new Half(1), bits = new Uint16Array((half as unknown as Uint16Array).buffer);
    const edges = [0, -0, 1, -0.25, 4.5, 65504, 65520, 1e9, -1e9, 2 ** -14, 2 ** -24, 2 ** -25, 3 * 2 ** -25, 1 + 2 ** -11, 1 + 3 * 2 ** -11, 2047.5 * 2 ** -10];
    let seed = 1;
    const random = Array.from({ length: 20000 }, () => ((seed = seed * 48271 % 2147483647) / 2147483647 - 0.3) * 10 ** (seed % 12 - 8));
    for (const v of [...edges, ...random]) { half[0] = Math.fround(v); expect(toHalf(v), String(v)).toBe(bits[0]); }
  });

  it('šikmá normála se liší nejvýš o půl stupně a delší se před zápisem zkrátí', () => {
    const a = new THREE.BufferAttribute(new Int8Array(4), 4, true);
    const n = new THREE.Vector3(3, 2, -1).normalize();
    setNormal(a, 0, 3, 2, -1);
    expect(new THREE.Vector3(a.getX(0), a.getY(0), a.getZ(0)).angleTo(n)).toBeLessThan(THREE.MathUtils.degToRad(0.5));
  });

  it('dávka přijme další geometrie i přepis geometrie za běhu a zachová formát po zvětšení', () => {
    const batch = new ColorBatch(new THREE.MeshBasicMaterial({ vertexColors: true }), { name: 'test', vertices: 4, indices: 4 });
    const id = batch.addGeometry(triangle([1, 0, 0]));
    batch.addGeometry(triangle([0, 1, 0]));
    batch.mesh.setGeometryAt(id, packGeometry(triangle([0, 0, 1])));
    const { color, normal } = batch.mesh.geometry.attributes;
    expect([read(color, 0, 0), read(color, 0, 2), read(color, 3, 1)]).toEqual([0, 1, 1]);
    expect(color.array.constructor).toBe(packGeometry(triangle([0, 0, 0])).attributes.color.array.constructor);
    expect(normal.array.constructor).toBe(Int8Array);
  });

  it('prázdná dávka má při překladu shaderů barvu stejné šířky jako plná a potom zase žádnou', () => {
    const batch = new ColorBatch(new THREE.MeshBasicMaterial({ vertexColors: true }), { name: 'prazdna' });
    const width = (): number | undefined => batch.mesh.geometry.attributes.color?.itemSize;
    expect(withBatchColors(batch.mesh, width)).toBe(4);
    expect(width()).toBeUndefined();
    batch.add(triangle([1, 1, 1]));
    expect(withBatchColors(batch.mesh, width)).toBe(4);
    expect(width()).toBe(4);
  });

  it('bez Float16Array leží poloviční čísla v HalfArray a značka přejde i do dávky po zvětšení', () => {
    vi.stubGlobal('Float16Array', undefined);
    try {
      const batch = new ColorBatch(new THREE.MeshBasicMaterial({ vertexColors: true }), { name: 'stary', vertices: 3, indices: 3 });
      batch.add(triangle([-0.25, 4.5, 1]));
      batch.add(triangle([1, 0, 0]));
      const { color } = batch.mesh.geometry.attributes;
      expect((color.array as HalfArray).isHalfArray).toBe(true);
      expect([0, 1, 2, 3].map((c) => read(color, 0, c))).toEqual([-0.25, 4.5, 1, 1]);
      expect(read(color, 3, 0)).toBe(1);
    } finally { vi.unstubAllGlobals(); }
  });
});
