import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findWeld, weldGeometry } from '../../src/render/weldVertices';

/** bajty všech atributů pro každý roh trojúhelníku */
function corners(g: THREE.BufferGeometry): string[] {
  const out: string[] = [], n = g.index ? g.index.count : g.getAttribute('position').count;
  for (let k = 0; k < n; k++) {
    const v = g.index ? g.index.getX(k) : k;
    out.push(Object.values(g.attributes).map((a) => {
      const array = a.array as Float32Array, size = a.itemSize * array.BYTES_PER_ELEMENT;
      return new Uint8Array(array.buffer, array.byteOffset + v * size, size).join();
    }).join(';'));
  }
  return out;
}

describe('weldVertices', () => {
  it('sloučí jen vrcholy shodné ve všech atributech a rohy trojúhelníků nechá na bit stejné', () => {
    const source = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4).toNonIndexed();
    source.setAttribute('paint', new THREE.BufferAttribute(new Uint8Array(source.getAttribute('position').count * 3).fill(7), 3, true));
    source.addGroup(0, 6, 1);
    const welded = weldGeometry(source);
    expect(welded).not.toBe(source);
    expect(welded.getAttribute('position').count).toBeLessThan(source.getAttribute('position').count / 3);
    expect(welded.index!.array).toBeInstanceOf(Uint16Array);
    expect(welded.getAttribute('paint').normalized).toBe(true);
    expect(welded.groups).toEqual(source.groups);
    expect(corners(welded)).toEqual(corners(source));
    expect(weldGeometry(welded)).toBe(welded);
  });

  it('neslučuje vrcholy, které se liší jen jedním atributem nebo znaménkem nuly', () => {
    const position = new Float32Array([0, 0, 0, 0, 0, 0]);
    expect(findWeld([{ array: position, itemSize: 3 }, { array: new Uint8Array([1, 2]), itemSize: 1 }], 2)).toBeNull();
    expect(findWeld([{ array: new Float32Array([0, 0, 0, -0, 0, 0]), itemSize: 3 }], 2)).toBeNull();
    expect(findWeld([{ array: position, itemSize: 3 }], 2)!.count).toBe(1);
  });

  it('index nad 65 535 vrcholů zůstane 32bitový', () => {
    const n = 70000, position = new Float32Array((n + 3) * 3);
    for (let i = 0; i < n; i++) position[i * 3] = i + 1;
    position.set([1, 0, 0, 2, 0, 0, 3, 0, 0], n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    const index = new Uint32Array(n + 3).map((_, i) => i);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const welded = weldGeometry(g);
    expect(welded.getAttribute('position').count).toBe(n);
    expect(welded.index!.array).toBeInstanceOf(Uint32Array);
    expect(corners(welded)).toEqual(corners(g));
  });
});
