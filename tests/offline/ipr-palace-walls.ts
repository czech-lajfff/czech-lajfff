import { Vector3 } from 'three';
import { expect, vi } from 'vitest';
import { pointInRing } from '../../src/core/util';
import type { BuildingRec } from '../../src/data/types';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import * as palace from '../../src/world/lazanskyPalace';
import type { PortalMesh } from '../../src/world/portalParts';

// Hrany od Národní k severnímu konci nábřeží, včetně tří rizalitů.
// Krátké odskoky mezi nimi a obě sousední zdi zůstávají v běžné kontrole.
export const palaceEdges = [1, 3, 5, 6, 8, 10];

// Rozsahy v indexu měříme při stavbě. Počet trojúhelníků výzdoby není součástí smlouvy.
export function checkPalaceParts(build: () => GeoArrays, rec: BuildingRec, neighbours: BuildingRec[], far: boolean, bottom: number, eave: number) {
  const offset = (gb: PortalMesh) => (gb as PortalMesh & { i: number }).i;
  const fronts: [number, number, number][] = [];
  let roofStart = -1;
  const { palaceFront, palaceDormers } = palace;
  const front = vi.spyOn(palace, 'palaceFront').mockImplementation((...args) => {
    const [gb, , , , , , a, b] = args, start = offset(gb);
    const edge = palaceEdges.find(i => rec.p[2*i] === b[0] && rec.p[2*i+1] === b[1]
      && rec.p[2*i+2] === a[0] && rec.p[2*i+3] === a[1]);
    expect(edge).toBeDefined();
    const result = palaceFront(...args);
    fronts.push([start, offset(gb), edge!]);
    return result;
  });
  const dormers = vi.spyOn(palace, 'palaceDormers').mockImplementation((...args) => {
    roofStart = offset(args[0]);
    palaceDormers(...args);
  });
  let g: GeoArrays;
  try { g = build(); } finally { front.mockRestore(); dormers.mockRestore(); }
  expect(fronts.map(r => r[2])).toEqual(far ? [] : palaceEdges);
  expect(roofStart).toBeGreaterThan(0);
  expect(roofStart).toBeLessThan(g.index.length);
  const point = (i: number) => new Vector3().fromArray(g.position, g.index[i] * 3);
  const normal = (i: number) => new Vector3().fromArray(g.normal, g.index[i] * 3);
  const nearby = neighbours.filter(b => b.id !== rec.id && b.p.some((x, i) => !(i % 2)
    && x > -600 && x < -520 && b.p[i+1] > 600 && b.p[i+1] < 690));
  function triangle(i: number) {
    const a = point(i), b = point(i+1), c = point(i+2);
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    for (let k = i; k < i+3; k++) {
      if (!(cross.dot(normal(k)) > 0)) throw new Error(`303388: otočený nebo nulový trojúhelník ${i}`);
      if (far) expect(g.extra[4*g.index[k]+2]).toBe(1);
    }
    const mid = a.clone().add(b).add(c).divideScalar(3);
    for (const other of nearby) {
      if (pointInRing(mid.x, mid.z, other.p) && !other.holes?.some(h => pointInRing(mid.x, mid.z, h)))
        throw new Error(`303388: trojúhelník ${i} uvnitř ${other.id}`);
    }
    return cross;
  }
  for (let i = roofStart; i < g.index.length; i += 3) triangle(i);
  const index = g.index.slice(0, roofStart);
  let src = 0, dst = 0;
  for (const [start, end, edge] of fronts) {
    index.copyWithin(dst, src, start);
    dst += start - src;
    src = end;
    const [x, z, bx, bz] = rec.p.slice(2*edge, 2*edge+4);
    const n = new Vector3(bz-z, 0, x-bx).normalize();
    const plane = (p: Vector3) => (p.x-x)*n.x + (p.z-z)*n.z;
    let area = 0;
    for (let i = start; i < end; i += 3) {
      const cross = triangle(i);
      if (normal(i).dot(n) < -0.0001) throw new Error(`303388: normála do domu na hraně ${edge}, index ${i}`);
      // Jen líc nosné zdi, bez překrývajících se vystupujících říms, výkladců a ostění.
      if ([i,i+1,i+2].every(k => Math.abs(plane(point(k))) < 0.0001)) area += cross.dot(n) / 2;
    }
    expect(area, `303388: plocha hrany ${edge}`).toBeCloseTo(Math.hypot(bx-x, bz-z) * (eave-bottom), 2);
  }
  index.copyWithin(dst, src);
  return { ...g, index: index.subarray(0, dst + roofStart - src) };
}
