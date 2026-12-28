import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARCHETYPES } from '../../src/people/archetypes';
import { buildFigure, type Lod } from '../../src/people/figure';
import { GeometryPool, compactGeometry, geometryKey, packedFigure } from '../../src/people/peopleGeometry';

/** to, co dostane shader: atributy po trojúhelnících v pořadí indexu, po bajtech (porovnání `Buffer` je řádově rychlejší než po prvcích) */
const drawn = (g: THREE.BufferGeometry) => Object.entries(g.attributes).map(([name, a]) => {
  const index = g.index!, data = a.array, out = new Float32Array(index.count * a.itemSize);
  for (let i = 0, o = 0; i < index.count; i++) for (let c = 0, v = index.getX(i) * a.itemSize; c < a.itemSize; c++) out[o++] = data[v + c];
  return [name, Buffer.from(out.buffer)] as const;
});

describe('úsporná geometrie jednoduchých postav', () => {
  it('nakreslí bit po bitu totéž z méně vrcholů', () => {
    let before = 0, after = 0;
    ARCHETYPES.forEach((_, a) => ([0, 1, 2] as Lod[]).forEach((l) => {
      const raw = buildFigure(a, l), want = drawn(raw), sphere = raw.boundingSphere!.clone(), count = raw.attributes.position.count;
      const g = compactGeometry(raw);
      const got = drawn(g);
      expect(got.map(([name]) => name)).toEqual(want.map(([name]) => name));
      want.forEach(([name, bytes], k) => expect(got[k][1].equals(bytes), `${a}/${l} ${name}`).toBe(true));
      expect(g.boundingSphere).toEqual(sphere);
      expect(new Set(g.index!.array).size).toBe(g.attributes.position.count);
      before += count; after += g.attributes.position.count;
    }));
    expect(after).toBeLessThan(before * 0.85);
  });

  it('shodnou geometrii má dávka jen jednou a rozdílnou nesloučí', () => {
    const a = compactGeometry(buildFigure(0, 1)), twin = compactGeometry(buildFigure(0, 1)), moved = twin.clone();
    moved.attributes.position.setY(0, moved.attributes.position.getY(0) + 0.001);
    const n = a.attributes.position.count, mesh = new THREE.BatchedMesh(4, n * 3, a.index!.count * 3, new THREE.MeshBasicMaterial()), pool = new GeometryPool(mesh);
    const id = pool.add(a);
    expect(pool.add(twin)).toBe(id);
    expect(pool.missing([twin, moved, moved.clone()])).toEqual([moved]);
    // stejný klíč s jinými daty nestačí
    expect(pool.find(moved, geometryKey(packedFigure(a)))).toBeUndefined();
    expect(pool.add(moved)).not.toBe(id);
    mesh.dispose();
  });

  it('shodné zhuštěné geometrie dostanou stejné id i dál v dávce, různé ne', () => {
    const list = [0, 1, 2].map((arch) => compactGeometry(buildFigure(arch * 7, 1))), sum = (f: (g: THREE.BufferGeometry) => number) => 2 * list.reduce((n, g) => n + f(g), 0);
    const mesh = new THREE.BatchedMesh(8, sum((g) => g.attributes.position.count), sum((g) => g.index!.count), new THREE.MeshBasicMaterial()), pool = new GeometryPool(mesh);
    const ids = list.map((g) => pool.add(g));
    expect(new Set(ids).size).toBe(3);
    // druhá a třetí leží za začátkem dávky: porovnání musí sedět i na bajtových a celočíselných atributech
    expect(list.map((g) => pool.add(g.clone()))).toEqual(ids);
    for (const [name, c] of [['normal', 0], ['aRig', 1]] as const) {
      const other = list[2].clone(), at = other.getAttribute(name) as THREE.BufferAttribute, last = other.index!.getX(other.index!.count - 1);
      at.setComponent(last, c, at.getComponent(last, c) + (name === 'normal' ? -Math.sign(at.getComponent(last, c) || 1) * 0.5 : 1));
      expect(pool.find(other, geometryKey(packedFigure(list[2])))).toBeUndefined();
      expect(pool.find(other)).toBeUndefined();
    }
  });
});
