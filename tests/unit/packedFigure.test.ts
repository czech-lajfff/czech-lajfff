import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { figureGeometries, PeopleRenderer } from '../../src/people/PeopleRenderer';
import { packedFigure, RIG_SCALE } from '../../src/people/peopleGeometry';

describe('zhuštěné sítě postav v dávce', () => {
  it('aRig drží přesně a normála se liší nejvýš o stupeň', () => {
    for (const row of figureGeometries()) for (const g of row) {
      const p = packedFigure(g), rig = g.getAttribute('aRig'), r = p.getAttribute('aRig'), nor = g.getAttribute('normal'), n = p.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3();
      let drift = 0, turn = 0;
      for (let i = 0; i < rig.count; i++) {
        drift = Math.max(drift, Math.abs(r.getX(i) / RIG_SCALE[0] - rig.getX(i)), Math.abs(r.getY(i) / RIG_SCALE[1] - rig.getY(i)), Math.abs(r.getZ(i) / RIG_SCALE[2] - rig.getZ(i)));
        a.fromBufferAttribute(nor, i).normalize(); b.fromBufferAttribute(n, i).normalize();
        if (a.lengthSq()) turn = Math.max(turn, a.angleTo(b));
      }
      expect(drift).toBeLessThan(0.0005);
      expect(turn).toBeLessThan(Math.PI / 180);
    }
  });

  it('dávka má 24 B na vrchol', () => {
    const g = new PeopleRenderer({ capacity: 32 }).mesh.geometry;
    expect(Object.values(g.attributes).reduce((n, a) => n + (a as THREE.BufferAttribute).array.BYTES_PER_ELEMENT * a.itemSize, 0)).toBe(24);
  });
});
