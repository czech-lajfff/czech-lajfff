import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { ringArea } from '../../src/core/util';
import type { IprFace } from '../../src/data/ipr3d';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';

const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });

// Vyšší deska mezi dvěma nízkými. Výplň až k okapu tvoří tři
// trojúhelníky. Obě původní úhlopříčky vycházejí z levé špičky.
it.each([.125, .5])('podepře bok stupně skutečnou výplní jen u tenkého klínu (z = %s)', z => {
  const p = Float32Array.of(0, -5, 12, -5, 12, 2 * z, 0, .25);
  const measured = [
    face([0, 9, -5], [0, 9, 0], [1, 9, 0]), face([0, 9, -5], [1, 9, 0], [1, 9, -5]),
    face([1, 12, -5], [1, 12, 0], [11, 12, z]), face([1, 12, -5], [11, 12, z], [11, 12, -5]),
    face([11, 9, -5], [11, 9, z], [12, 9, 2 * z]), face([11, 9, -5], [12, 9, 2 * z], [12, 9, -5]),
  ];
  const roof = fitIprRoof({ id: 1, h: 10, p }, measured, 0)!;
  for (const [mesh, steps] of [[roof.near, roof.risers], [roof.far, roof.farRisers]] as const) {
    expect(steps).toHaveLength(4);
    expect(steps).toContainEqual({ a: [0, 9, 0], b: [1, 12, 0], lowA: 9, lowB: 9, nx: 0, nz: -1 });
    expect(mesh.every(t => roofNormal(t)[1] > 0)).toBe(true);
    expect(mesh.reduce((area, t) => area + roofNormal(t)[1] / 2, 0)).toBeCloseTo(Math.abs(ringArea(p)), 8);
    const height = (x: number, z: number) => {
      const ray = new Ray(new Vector3(x, 20, z), new Vector3(0, -1, 0));
      const hits = mesh.flatMap(([a, b, c]) => {
        const hit = ray.intersectTriangle(new Vector3(...a), new Vector3(...b), new Vector3(...c), true, new Vector3());
        return hit ? [hit.y] : [];
      });
      expect(hits).toHaveLength(1);
      return hits[0];
    };
    expect(height(.5, -.015)).toBeCloseTo(9);
    expect(height(5, -1)).toBeCloseTo(12);
    expect(height(11.5, -1)).toBeCloseTo(9);
    // V širším klínu zůstane původní spád k šikmé úhlopříčce.
    expect(height(.5, .015)).toBeCloseTo(z === .125 ? 10.5 : 9 + 3 * (.5 - 10 * .015 / z), 8);
  }
});
