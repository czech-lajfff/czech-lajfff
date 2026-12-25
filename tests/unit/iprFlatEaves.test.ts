import { expect, it } from 'vitest';
import type { RoofPoint } from '../../src/data/ipr3d';
import type { IprRoof } from '../../src/world/iprRoof';
import { flatEaves } from '../../src/world/iprFlatEaves';
import { IprWallEdges } from '../../src/world/iprWallMesh';

function roof(): IprRoof {
  const a: RoofPoint = [500, 20, 100], m: RoofPoint = [502, 20, 100];
  const b: RoofPoint = [504, 20, 100], c: RoofPoint = [502, 20, 104];
  const near: IprRoof['near'] = [[a, c, m], [m, c, b]];
  const joins = [{ a, b: m, nx: 0, nz: -1 }, { a: m, b, nx: 0, nz: -1 }];
  return { eave: 16, seamWidth: 0, near, far: near, joins, farJoins: joins, risers: [], farRisers: [], details: [] };
}

it('zkrátí dělení štítu a krytiny společně, původní síť a přehled zůstanou beze změny', () => {
  const r = roof(), edges = new IprWallEdges();
  edges.add(500, 100, 504, 100);
  const a = flatEaves(r, edges);
  expect(a.near).toEqual([[[500, 20, 100], [502, 20, 104], [504, 20, 100]]]);
  expect(a.joins).toEqual([{ ...r.joins[0], b: r.joins[1].b }]);
  expect(a.far).toBe(r.far);
  expect(a.farJoins).toBe(r.farJoins);
  expect(r).toEqual(roof());
  r.near.reverse();
  expect(flatEaves(r, edges).near).toEqual(a.near);
});

it('nespojí odkrytý okraj, otvor, zlom normály nebo UV ani neúplný vějíř', () => {
  const keep = (change: (r: IprRoof, edges: IprWallEdges) => void) => {
    const r = roof(), edges = new IprWallEdges();
    change(r, edges);
    expect(flatEaves(r, edges)).toEqual(r);
  };
  keep(r => { r.joins[1].a = [502.1, 20, 100]; });
  keep(r => { r.joins[1].nz = 1; });
  keep(r => { r.joins[0].b[2] += .001; });
  keep(r => { r.near[1][1][1] += .01; });
  keep(r => { r.near[1][1][2] = -1; });
  keep(r => { r.near.pop(); });
  keep(r => { r.near.push([...r.near[0]]); });
  keep(r => { r.eave = 20; });
  keep(r => { r.details.push([r.joins[0].b, [502, 21, 100], [503, 21, 100]]); });
  keep(r => { r.risers.push({ ...r.joins[0], lowA: 19, lowB: 18 }); });
  keep((_, e) => e.add(500, 100, 502, 100));
  keep((_, e) => e.keepDirection(0, -1));
});
