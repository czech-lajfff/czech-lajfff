import { describe, expect, it } from 'vitest';
import { joinRoofFaces } from '../../src/world/iprRoofFaces';
import { roofNormal } from '../../src/world/iprPanelCut';
import type { IprFace, RoofPoint } from '../../src/data/ipr3d';

type Tri = IprFace['points'];
/** obdélník x0–x1 × z0–z1 s výškou `y`, rozdělený na mřížku nx × nz */
function sheet(x0: number, x1: number, z0: number, z1: number, nx: number, nz: number, y: (x: number, z: number) => number): Tri[] {
  const at = (i: number, k: number): RoofPoint => { const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * k / nz; return [x, y(x, z), z]; };
  const out: Tri[] = [];
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    out.push([at(i, k), at(i, k + 1), at(i + 1, k + 1)], [at(i, k), at(i + 1, k + 1), at(i + 1, k)]);
  }
  return out;
}
const plan = (tris: Tri[]) => tris.reduce((s, t) => s + Math.abs(roofNormal(t)[1]) / 2, 0);
const drawn = (mesh: Tri[], keep?: (t: Tri) => boolean) => joinRoofFaces(mesh, keep).flatMap(f => f.tris.map(t => t.map(i => f.points[i]) as Tri));

describe('spojení úlomků střechy IPR', () => {
  it('vodorovná střecha rozsekaná na mřížku se kreslí dvěma trojúhelníky a drží plochu i orientaci', () => {
    const mesh = sheet(0, 10, 0, 6, 5, 3, () => 15.5), out = joinRoofFaces(mesh);
    expect(mesh).toHaveLength(30);
    expect(out).toHaveLength(1);
    expect(out[0].tris).toHaveLength(2);
    expect(plan(drawn(mesh))).toBeCloseTo(60, 6);
    for (const t of drawn(mesh)) expect(roofNormal(t)[1]).toBeGreaterThan(0);
  });

  it('dvě roviny sedlové střechy zůstanou zvlášť a hřeben drží výšku', () => {
    const mesh = [...sheet(0, 5, 0, 8, 2, 4, x => 10 + x), ...sheet(5, 10, 0, 8, 2, 4, x => 20 - x)];
    const out = joinRoofFaces(mesh);
    expect(out.map(f => f.tris.length)).toEqual([2, 2]);
    expect(Math.max(...out.flatMap(f => f.points.map(p => p[1])))).toBe(15);
    expect(plan(drawn(mesh))).toBeCloseTo(80, 6);
  });

  it('světlík uprostřed zůstane otevřený', () => {
    const mesh = sheet(0, 9, 0, 9, 3, 3, () => 8).filter(t => {
      const x = (t[0][0] + t[1][0] + t[2][0]) / 3, z = (t[0][2] + t[1][2] + t[2][2]) / 3;
      return !(x > 3 && x < 6 && z > 3 && z < 6);
    });
    const out = joinRoofFaces(mesh);
    expect(out).toHaveLength(1);
    expect(out[0].tris).toHaveLength(8);
    expect(plan(drawn(mesh))).toBeCloseTo(72, 6);
  });

  it('vrchol, který drží zlom obvodu, nezmizí a plochy v různé výšce se nespojí', () => {
    const mesh = [...sheet(0, 4, 0, 4, 1, 1, () => 8), ...sheet(4, 8, 0, 2, 1, 1, () => 8), ...sheet(4, 8, 2, 4, 1, 1, () => 8.02)];
    const out = joinRoofFaces(mesh);
    expect(out.reduce((s, f) => s + f.tris.length, 0)).toBeLessThanOrEqual(mesh.length);
    expect(plan(drawn(mesh))).toBeCloseTo(32, 6);
    expect(out.some(f => f.points.some(p => p[1] === 8) && f.points.some(p => p[1] === 8.02))).toBe(false);
  });

  it('svislé štíty a chráněné trojúhelníky zůstanou beze změny', () => {
    const wall: Tri[] = [[[0, 0, 0], [4, 0, 0.01], [4, 3, 0.02]], [[0, 0, 0], [4, 3, 0.02], [0, 3, 0.01]]];
    expect(joinRoofFaces(wall).map(f => f.points)).toEqual(wall);
    const mesh = sheet(0, 4, 0, 4, 2, 2, () => 5), kept = new Set(mesh.slice(0, 2));
    const out = joinRoofFaces(mesh, t => kept.has(t));
    for (const t of kept) expect(out.some(f => f.source === t && !f.joined && f.points === t)).toBe(true);
  });
});
