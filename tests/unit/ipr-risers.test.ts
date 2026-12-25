import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { IprFace } from '../../src/data/ipr3d';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { fitIprRoof } from '../../src/world/iprRoof';

const slab = (x: number, z: number, w: number, d: number, y: number): IprFace[] => [
  { kind: 1, points: [[x, y, z], [w, y, z], [w, y, d]] },
  { kind: 1, points: [[x, y, z], [w, y, d], [x, y, d]] },
];
const house = { id: 1, h: 10, p: Float32Array.of(0, 0, 10, 0, 10, 8, 0, 8) };
const high = slab(0, 0, 10, 7, 12);

// Chybí pás 0..5 × 7..8. Výplň na x=5 klesá od stupně (12) k okapu (9),
// zatímco nejbližší deska má uvnitř této hrany všude výšku 9.
it.each([
  { reverse: false, split: false }, { reverse: true, split: false },
  { reverse: false, split: true }, { reverse: true, split: true },
])('uzavře právě bok výplně (opačné pořadí: $reverse, dílčí překryvy: $split)', ({ reverse, split }) => {
  const low = split ? [...slab(5, 7, 10, 7.4, 9), ...slab(5, 7.4, 10, 8, 9)] : slab(5, 7, 10, 8, 9);
  const rec = reverse ? { ...house, p: Float32Array.of(0, 8, 10, 8, 10, 0, 0, 0) } : house;
  const faces = structuredClone([...high, ...low]);
  if (reverse) for (const face of faces.reverse()) face.points.reverse();
  const iprRoof = fitIprRoof(rec, faces, 0)!;
  const info = { rec, base: 0, top: 10, iprRoof };
  for (const [steps, g] of [
    [iprRoof.risers, buildTileGeometry([info], () => false)!],
    [iprRoof.farRisers, buildLodGeometry([{ b: rec, base: 0, tx: 0, tz: 0 }], undefined, true, new Map([[rec.id, info]]))!],
  ] as const) {
    expect(steps).toHaveLength(2);
    const side = steps.find(s => s.a[0] === 5 && s.b[0] === 5)!;
    expect(side).toMatchObject({ a: [5, 9, 8], b: [5, 12, 7], lowA: 9, lowB: 9, nx: 1 });
    const vertex = (i: number) => new Vector3().fromArray(g.position, g.index[i] * 3);
    const hits = (sign: number, y: number, z: number) => {
      const ray = new Ray(new Vector3(5 + sign * .01, y, z), new Vector3(-sign, 0, 0));
      let n = 0;
      for (let i = 0; i < g.index.length; i += 3) {
        const p = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
        if (p && Math.abs(p.x - 5) < .001) n++;
      }
      return n;
    };
    for (const z of [7.2, 7.8]) {
      expect(hits(1, 9.3, z)).toBe(1);
      expect(hits(-1, 9.3, z)).toBe(0);
    }
    expect(hits(1, 10, 7.8)).toBe(0); // nad šikmou hranou
    expect(hits(1, 8, 7.2)).toBe(0); // pod deskou
  }
});

it('nevytvoří bok přes mezeru mezi deskami ani přes dvojí pokrytí', () => {
  const first = slab(5, 7, 10, 7.4, 9);
  for (const z of [7.6, 7.2]) {
    const roof = fitIprRoof(house, [...high, ...first, ...slab(5, z, 10, 8, 9)], 0)!;
    for (const steps of [roof.risers, roof.farRisers]) expect(steps.some(s => s.a[0] === 5 && s.b[0] === 5)).toBe(false);
  }
});

it('neprodlužuje stupeň do dvora ani do světlíku', () => {
  for (const w of [1, .2]) {
    const hole = Float32Array.of(5 - w, 7.25, 5 + w, 7.25, 5 + w, 7.25 + w / 2, 5 - w, 7.25 + w / 2);
    const roof = fitIprRoof({ ...house, holes: [hole] }, [...high, ...slab(5, 7, 10, 8, 9)], 0)!;
    for (const steps of [roof.risers, roof.farRisers]) expect(steps).toHaveLength(1);
  }
});

it('nepřekrývá již doloženou svislou plochu detailu', () => {
  const wall: IprFace = { kind: 2, points: [[5, 9, 7], [5, 12, 7], [5, 9, 7.8]] };
  const roof = fitIprRoof(house, [...high, ...slab(5, 7, 10, 8, 9), wall], 0)!;
  expect(roof.details).toHaveLength(1);
  for (const steps of [roof.risers, roof.farRisers]) expect(steps).toHaveLength(1);
});
