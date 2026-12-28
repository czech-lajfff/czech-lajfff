import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { maskedGeometry, type UltraPart } from '../../src/people/ultra/ultraAssets';
import { garmentMask } from '../../src/people/ultra/ultraLook';
import { simplify } from '../../src/people/ultra/ultraShade';

/** dva trojúhelníky nad sebou; horní zakrývá tričko, dolní nic */
function twoFaces(): UltraPart {
  const geometry = new THREE.BufferGeometry(), y = [0, 0, 0.1, 1, 1, 1.1];
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(y.flatMap((v, i) => [(i % 3) * 0.1, v, 0])), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(18), 3));
  const meta = new Uint8Array(24);
  for (const i of [3, 4, 5]) meta[i * 4 + 1] = garmentMask(['tee']);
  geometry.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
  const index = new Uint16Array([0, 1, 2, 3, 4, 5]);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return { geometry, index };
}

describe('paměť variant postav Ultra', () => {
  it('masky, které vyjdou na tutéž síť, sdílejí jednu geometrii; jiná síť a jiné tělo ne', () => {
    const part = twoFaces(), none = maskedGeometry('mem', 'jeans', part, 0);
    expect(maskedGeometry('mem', 'jeans', part, garmentMask(['coat']))).toBe(none);
    const under = maskedGeometry('mem', 'jeans', part, garmentMask(['tee']));
    expect(under).not.toBe(none);
    expect(Array.from(under.getIndex()!.array)).toEqual([0, 1, 2]);
    expect(maskedGeometry('mem', 'jeans', part, garmentMask(['tee', 'coat']))).toBe(under);
    expect(maskedGeometry('mem2', 'jeans', part, 0)).not.toBe(none);
  });

  it('zjednodušené díly pro stín mají vrcholy variant společné a každá svůj index', () => {
    const part = twoFaces(), a = simplify(maskedGeometry('mem3', 'jeans', part, 0)), b = simplify(maskedGeometry('mem3', 'jeans', part, garmentMask(['tee'])));
    expect(b.position).toBe(a.position);
    expect(a.index).toBeInstanceOf(Uint16Array);
    expect([a.index.length, b.index.length]).toEqual([6, 3]);
  });
});
