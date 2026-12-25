import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { IprFace, RoofPoint } from '../../src/data/ipr3d';
import { buildLodGeometry, buildTileGeometry, type GeoArrays } from '../../src/world/buildingGeometry';
import { fitIprRoof } from '../../src/world/iprRoof';

// Dvě desky se stýkají na z = 4. U jejich konce B zůstane do obrysu jen 4 cm.
// A je špička buď na obrysu, nebo těsně uvnitř (před kvantováním).
const rec = { id: 1, h: 10, p: Float32Array.of(4, 0, 0, 4, 0, 6, 4.04, 4) };
const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });
const b: RoofPoint = [4, 10.5, 4];
function slabs(a: RoofPoint) {
  return [face(a, [4, 10, 4], [0, 10, 4]), face([0, 10.5, 6], b, [0, 10.5, 4])];
}

function meshes(faces: IprFace[]) {
  const iprRoof = fitIprRoof(rec, faces, 0)!;
  const info = { rec, base: 0, top: 10, iprRoof };
  return [
    { g: buildTileGeometry([info], () => false)!, steps: iprRoof.risers },
    {
      g: buildLodGeometry([{ b: rec, base: 0, tx: 0, tz: 0 }], undefined, true, new Map([[rec.id, info]]))!,
      steps: iprRoof.farRisers,
    },
  ];
}

function hits(g: GeoArrays, origin: Vector3, direction: Vector3, cull = true) {
  const vertex = (i: number) => new Vector3().fromArray(g.position, g.index[i] * 3);
  const ray = new Ray(origin, direction);
  const points = [];
  for (let i = 0; i < g.index.length; i += 3) {
    const p = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), cull, new Vector3());
    if (p) points.push(p);
  }
  return points;
}

function section(g: GeoArrays, p: Vector3, n: Vector3) {
  const side = (sign: number) => p.clone().addScaledVector(n, sign * .002);
  const top = (sign: number) => Math.max(...hits(g, side(sign).setY(100), new Vector3(0, -1, 0)).map(q => q.y));
  expect(top(1)).toBeCloseTo(10, 5);
  expect(top(-1)).toBeGreaterThan(p.y);
  const count = (sign: number, cull: boolean) => hits(g, side(sign), n.clone().multiplyScalar(-sign), cull)
    .filter(q => q.distanceTo(p) < .001).length;
  return [count(1, true), count(-1, true), count(1, false), count(-1, false)];
}

for (const a of [[4, 10, 0], [3.98, 10, .04]] satisfies RoofPoint[]) {
  const normal = new Vector3(a[2] - b[2], 0, b[0] - a[0]).normalize();
  const center = new Vector3(...a).add(new Vector3(...b)).add(new Vector3(4, 10, 4)).divideScalar(3);

  it('odliší styk desek od konce triangulované výplně u A = ' + a, () => {
    for (const { g, steps } of meshes(slabs(a))) {
      expect(section(g, new Vector3(2, 10.2, 4), new Vector3(0, 0, -1))).toEqual([1, 0, 1, 1]);
      // Na obrysu vyžadujeme uzávěr po #621. U vnitřní špičky ověříme
      // obě kóty a vykreslení každého přiznaného boku, nikoli přítomnost chyby.
      const sides = steps.length - 1;
      if (a[2] === 0) expect(sides).toBe(1);
      else expect(sides).toBeLessThanOrEqual(1);
      expect(section(g, center, normal)).toEqual([sides, 0, sides, sides]);
    }
  });

  it('uzavře stejný řez právě jednou při přímo doložené třetí desce u A = ' + a, () => {
    const measured = face(a, b, [rec.p[6], 10.5, 4]);
    for (const { g, steps } of meshes([...slabs(a), measured])) {
      expect(steps).toHaveLength(2);
      expect(section(g, center, normal)).toEqual([1, 0, 1, 1]);
    }
  });
}

it('nepřidá bok při mezeře ani překryvu na spodní hraně', () => {
  const a: RoofPoint = [4, 10, 0];
  const [, high] = slabs(a);
  for (const z of [1.9, 2.1]) {
    const roof = fitIprRoof(rec, [high, face(a, [4, 10, z], [0, 10, 4]), face([4, 10, 2], [4, 10, 4], [0, 10, 4])], 0)!;
    for (const steps of [roof.risers, roof.farRisers]) {
      expect(steps).toHaveLength(1);
      expect(steps[0]).toMatchObject({ nz: -1, lowA: 10, lowB: 10 });
    }
  }
});

it('neuzavírá samotnou výplň mezi stejně vysokými deskami', () => {
  const faces = structuredClone(slabs([3.98, 10, .04]));
  for (const f of faces) for (const p of f.points) p[1] = 10;
  const roof = fitIprRoof(rec, faces, 0)!;
  expect(roof.risers).toEqual([]);
  expect(roof.farRisers).toEqual([]);
});
