import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { trackGeometry } from '../../src/transit/Transit';

describe('kolejové pásy v úsporném zápisu', () => {
  it('drží polohy přesně, normály i barvy pod rozlišením obrazu', () => {
    const colors = ['#2b2b2b', '#77706a', '#55565a'].map((c) => new THREE.Color(c));
    const nor = new THREE.Vector3(0.2, 0.95, -0.1).normalize();
    const b = { pos: [] as number[], nor: [] as number[], col: [] as number[] };
    colors.forEach((c, i) => {
      b.pos.push(i * 1234.5, 2.25, -i);
      const n = i ? nor : new THREE.Vector3(0, 1, 0);
      b.nor.push(n.x, n.y, n.z);
      b.col.push(c.r, c.g, c.b);
    });
    const g = trackGeometry(b), p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
    expect([...p.array]).toEqual([...new Float32Array(b.pos)]);
    expect([n.getX(0), n.getY(0), n.getZ(0)]).toEqual([0, 1, 0]);
    colors.forEach((_, i) => {
      expect(c.getW(i)).toBe(1);
      for (const [k, v] of [c.getX(i), c.getY(i), c.getZ(i)].entries()) expect(Math.abs(v - b.col[i * 3 + k])).toBeLessThan(1 / 65535);
      const len = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).angleTo(new THREE.Vector3(b.nor[i * 3], b.nor[i * 3 + 1], b.nor[i * 3 + 2]));
      expect(THREE.MathUtils.radToDeg(len)).toBeLessThan(0.5);
    });
    expect(g.boundingSphere).not.toBeNull();
    const stride = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => a.itemSize * (a.array as Int8Array).BYTES_PER_ELEMENT;
    expect([p, n, c].map((a) => stride(a))).toEqual([12, 4, 8]);
  });
});
