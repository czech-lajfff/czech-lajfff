// Tvar postav na nízké až vysoké (#1778): stejně trojúhelníků jako dřív, plošky ven, Ultra beze změny.
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { ARCHETYPES } from '../../src/people/archetypes';
import { buildFigure, LEVEL, TRI_CAP, triangles } from '../../src/people/figure';
import { roundFigure } from '../../src/people/limbJoints';
import { PART } from '../../src/people/rig';

/** podíl trojúhelníků dílu, jejichž vrcholové normály míří proti plošce určené pořadím vrcholů */
function flipped(g: THREE.BufferGeometry, parts: readonly number[]): number {
  const p = g.attributes.position, n = g.attributes.normal, rig = g.attributes.aRig, idx = g.index!;
  let bad = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    if (!parts.includes(Math.round(rig.getY(a)))) continue;
    const u = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)];
    const v = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)];
    const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const sum = [a, b, c].reduce((s, k) => s + face[0] * n.getX(k) + face[1] * n.getY(k) + face[2] * n.getZ(k), 0);
    if (sum < 0) bad++;
  }
  return bad;
}

describe('tvar postav (shaped)', () => {
  it('má v LOD0 i LOD1 přesně tolik trojúhelníků jako dřív a vejde se do stropu', () => {
    ARCHETYPES.forEach((a, i) => {
      for (const l of [LEVEL.LOD0, LEVEL.LOD1] as const) {
        const g = buildFigure(i, l, undefined, false, true);
        expect(triangles(g), a.id).toBe(triangles(buildFigure(i, l)));
        expect(triangles(g), a.id).toBeLessThanOrEqual(TRI_CAP[l]);
      }
      expect(triangles(roundFigure(i)), a.id).toBeLessThanOrEqual(TRI_CAP[0]);
    });
  });
  it('boty a podrážky mají všechny plošky ven', () => {
    ARCHETYPES.forEach((a, i) => expect(flipped(buildFigure(i, 0, undefined, false, true), [PART.SHOES, PART.SOLE]), a.id).toBe(0));
  });
  it('v Ultra (round) se tvar nemění', () => {
    ARCHETYPES.forEach((a, i) => {
      for (const l of [LEVEL.LOD0, LEVEL.LOD1, LEVEL.LOD2] as const) {
        const x = buildFigure(i, l, undefined, true, true), y = buildFigure(i, l, undefined, true);
        expect(Array.from(x.attributes.position.array), a.id).toEqual(Array.from(y.attributes.position.array));
        expect(Array.from(x.index!.array), a.id).toEqual(Array.from(y.index!.array));
      }
    });
  });
});
