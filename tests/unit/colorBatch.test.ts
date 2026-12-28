import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ColorBatch, packGeometry, setNormal, withBatchColors } from '../../src/world/colorBatch';

const triangle = (color: number[]): THREE.BufferGeometry => new THREE.BufferGeometry()
  .setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  .setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  .setAttribute('color', new THREE.Float32BufferAttribute([...color, ...color, ...color], 3));

describe('formát vrcholů barevné dávky', () => {
  const half = typeof (globalThis as { Float16Array?: unknown }).Float16Array === 'function';

  it('normála má čtyři bajty a barva drží záporné hodnoty, hodnoty nad 1 i tmavé odstíny', () => {
    const g = packGeometry(triangle([-0.25, 4.5, 0.0031]));
    const { normal, color } = g.attributes;
    expect([normal.array.constructor, normal.itemSize, normal.normalized]).toEqual([Int8Array, 4, true]);
    expect([normal.getX(0), normal.getY(0), normal.getZ(0)]).toEqual([0, 0, 1]);
    expect(color.itemSize).toBe(half ? 4 : 3);
    expect(color.getX(0)).toBe(-0.25);
    expect(color.getY(0)).toBe(4.5);
    expect(Math.abs(color.getZ(0) - 0.0031)).toBeLessThan(0.0031 / 1000);
    if (half) expect(color.getW(0)).toBe(1);
    const bytes = ['position', 'normal', 'color'].reduce((s, n) => s + g.attributes[n].itemSize * (g.attributes[n].array as Float32Array).BYTES_PER_ELEMENT, 0);
    expect(bytes).toBe(half ? 24 : 28);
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
    expect([color.getX(0), color.getZ(0), color.getY(3)]).toEqual([0, 1, 1]);
    expect(color.array.constructor).toBe(packGeometry(triangle([0, 0, 0])).attributes.color.array.constructor);
    expect(normal.array.constructor).toBe(Int8Array);
  });

  it('prázdná dávka má při překladu shaderů barvu stejné šířky jako plná a potom zase žádnou', () => {
    const batch = new ColorBatch(new THREE.MeshBasicMaterial({ vertexColors: true }), { name: 'prazdna' });
    const width = (): number | undefined => batch.mesh.geometry.attributes.color?.itemSize;
    expect(withBatchColors(batch.mesh, width)).toBe(half ? 4 : undefined);
    expect(width()).toBeUndefined();
    batch.add(triangle([1, 1, 1]));
    expect(withBatchColors(batch.mesh, width)).toBe(half ? 4 : 3);
    expect(width()).toBe(half ? 4 : 3);
  });
});
