import { describe, expect, it } from 'vitest';
import type { RoofPoint } from '../../src/data/ipr3d';
import { buildLodGeometry, buildTileGeometry, buildTileQuadrants, type PlacedBuilding } from '../../src/world/buildingGeometry';
import type { IprRoof } from '../../src/world/iprRoof';
import { LOD_EAVE_BIAS } from '../../src/world/iprEavesWindows';
import { IprWallEdges } from '../../src/world/iprWallMesh';

const rec = { id: 1, h: 12, p: Float32Array.of(0, 0, 8, 0, 8, 6, 0, 6) };
const joins = (top: RoofPoint[]) => top.slice(1).map((b, i) => ({ a: top[i], b, nx: 0, nz: -1 }));
const profile = (heights: number[]): RoofPoint[] => heights.map((y, i) => [8 * i / (heights.length - 1), y, 0]);

function mesh(walls: IprRoof['joins'], far: boolean, options: Partial<PlacedBuilding> = {}) {
  const iprRoof = { eave: 9, joins: walls, farJoins: walls, risers: [], farRisers: [],
    near: [], far: [], details: [], seamWidth: 0 };
  const info = { rec, base: 0, top: 12, iprRoof, ...options };
  return far
    ? buildLodGeometry([{ b: info.rec, base: 0, tx: -2, tz: 3 }], undefined, true, new Map([[rec.id, info]]))!
    : buildTileGeometry([info], () => false)!;
}

// Přehled spojí fasádu s výplní nad celou hranou do jednoho pásu od paty
// −3 m. Extra.z nese kótu okapu 9 m posunutou o LOD_EAVE_BIAS.
const BAND = Math.fround(LOD_EAVE_BIAS + 9);

describe.each([false, true])('Slepá výplň (vzdálená: %s)', far => {
  it.each([false, true])('sloučí čtyři pásy z osmi trojúhelníků na pět bez změny obvodu (opačně: %s)', reverse => {
    const top = profile([10, 12, 10, 12, 10]);
    const g = mesh(joins(reverse ? [...top].reverse() : top), far);
    const edge = (a: RoofPoint, b: RoofPoint) => [a.join(), b.join()].sort().join('|');
    const edges = new Map<string, number>();
    let triangles = 0, area = 0;
    for (let i = 0; i < g.index.length; i += 3) {
      const ids = Array.from(g.index.slice(i, i + 3));
      const points = ids.map((v): RoofPoint => [g.position[3 * v], g.position[3 * v + 1], g.position[3 * v + 2]]);
      if (far ? g.extra[4 * ids[0] + 2] !== BAND : !points.every(([, y]) => y >= 9)) continue;
      for (const [k, v] of ids.entries()) {
        expect(Array.from(g.extra.slice(v * 4, v * 4 + 4))).toEqual(far ? [-2, 3, BAND, 0] : [0, -1, 0, 0]);
        expect(Array.from(g.normal.slice(v * 3, v * 3 + 3))).toEqual([0, 0, -1]);
        const key = edge(points[k], points[(k + 1) % 3]);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
      const [a, b, c] = points;
      const twice = (b[1] - a[1]) * (c[0] - a[0]) - (c[1] - a[1]) * (b[0] - a[0]);
      expect(twice).toBeGreaterThan(0);
      area += twice / 2;
      triangles++;
    }
    // V přehledu navíc fasáda 8 × 12 m pod okapem, stejný počet trojúhelníků.
    expect({ area, triangles }).toEqual({ area: far ? 16 + 96 : 16, triangles: 5 });
    const low = far ? -3 : 9;
    const rim: RoofPoint[] = [...top, [8, low, 0], [0, low, 0]];
    for (const [i, p] of rim.entries()) {
      const key = edge(p, rim[(i + 1) % rim.length]);
      expect(edges.get(key)).toBe(1);
      edges.delete(key);
    }
    expect([...edges.values()]).toEqual([2, 2, 2, 2]);
  });

  it('při dosednutí obou konců na okap nechá právě jeden trojúhelník', () => {
    const g = mesh(joins(profile([9, 12, 9 + 1e-8])), far);
    expect(g.index.length / 3).toBe(8 + 1);
  });

  it('nepřeklene schod, mezeru ani dělení na fasádě', () => {
    const top = profile([11, 12, 11]);
    for (const p of [[4, 11, 0], [4.1, 12, 0]] as RoofPoint[]) {
      const walls = joins(top);
      walls[1].a = p;
      expect(mesh(walls, far).index.length / 3).toBe(8 + 4);
    }
    // Dělení fasády pás nepřeklene. V přehledu se každá polovina spojí
    // s výplní nad ní zvlášť, bez řezu na okapu (−2 trojúhelníky na polovinu).
    const p = Float32Array.of(0, 0, 4, 0, 8, 0, 8, 6, 0, 6);
    expect(mesh(joins(top), far, { rec: { ...rec, p } }).index.length / 3).toBe(far ? 10 : 10 + 4);
  });
});

it('nad průchodem ponechá původní spodní hrany', () => {
  const passage = { opens: [{ 0: [[2, 6] as [number, number]] }], walls: [], floors: [], lights: [] };
  const g = mesh(joins(profile([11, 12, 11, 12, 11])), false, { passage, streetHeight: () => 0 });
  const cuts = new Set<number>();
  for (let i = 0; i < g.position.length / 3; i++) {
    if (g.extra[i * 4 + 1] === -1 && g.position[i * 3 + 1] === 9) cuts.add(g.position[i * 3]);
  }
  expect(cuts).toEqual(new Set([0, 2, 4, 6, 8]));
});

it('odmítne i přímý pás, když by zaokrouhlení úzké části ve Float32 změnilo obsah', () => {
  const top: RoofPoint[] = [[2048, 19, 2048], [2048.001, 19, 2048.0003], [2058, 19, 2051]];
  const walls = joins(top).map(j => ({ ...j, nx: 3 / Math.sqrt(109), nz: -10 / Math.sqrt(109) }));
  expect(new IprWallEdges(true).fan(walls, 0, 9)).toBeUndefined();
  expect(new IprWallEdges().fan(walls, 0, 9)).toBeUndefined();
});

it('u místního štítu vyžaduje stejnou patu i shodné normály ve Float32', () => {
  const edges = new IprWallEdges();
  const walls = joins(profile([10, 12, 10]));
  const levels = new Map(walls.map(w => [w, 9]));
  walls[1].nz += Number.EPSILON;
  expect(edges.fan(walls, 0, 9, levels)?.last).toBe(1);
  levels.set(walls[1], 9.01);
  expect(edges.fan(walls, 0, 9, levels)).toBeUndefined();
  levels.set(walls[1], 9);
  walls[1].nx = .01;
  expect(edges.fan(walls, 0, 9, levels)).toBeUndefined();
});

it('štít v detailu spojí jen nad souvislou patou stejné stěny bez otvorů', () => {
  const edges = new IprWallEdges(true);
  const walls = joins(profile([10, 11, 12]));
  walls[1].nz += Number.EPSILON;
  expect(edges.fan(walls, 0, 9)?.last).toBe(1);
  expect(new IprWallEdges().fan(walls, 0, 9)).toBeUndefined();
  expect(edges.fan(walls.slice(0, 1), 0, 9)).toBeUndefined();
  expect(edges.fan(walls, 0, 9, new Map([[walls[0], 9]]))).toBeUndefined();
  walls[1].nx = .01;
  expect(edges.fan(walls, 0, 9)).toBeUndefined();
  walls[1].nx = 0;
  edges.keepDirection(0, -1);
  expect(edges.fan(walls, 0, 9)).toBeUndefined();
});

it('na styku dvou štítů nezamění barvu a při výpadku druhého nezmění první', () => {
  function house(x: number, c: string): PlacedBuilding {
    const p = rec.p.map((v, i) => i % 2 ? v : v + x);
    const top = profile([10, 11, 12, 11, 10]);
    for (const point of top) point[0] += x;
    const walls = joins(top);
    return { rec: { ...rec, p, id: x + 1, c }, base: 0, top: 12, iprRoof: {
      eave: 9, joins: walls, farJoins: walls, risers: [], farRisers: [],
      near: [], far: [], details: [], seamWidth: 0,
    } };
  }
  function fills(list: PlacedBuilding[]) {
    const g = buildTileQuadrants(list, () => false, -1250, 250)[1]!;
    const out: string[] = [];
    for (let i = 0; i < g.index.length; i += 3) {
      const vs = Array.from(g.index.slice(i, i + 3));
      if (!vs.every(v => g.position[3 * v + 1] >= 9 && g.extra[4 * v + 1] === -1)) continue;
      const colors = vs.map(v => g.color.slice(3 * v, 3 * v + 3).join());
      expect(new Set(colors).size).toBe(1);
      out.push(colors[0] + ':' + vs.map(v => g.position.slice(3 * v, 3 * v + 3).join()).join('|'));
    }
    return out.sort();
  }
  const left = house(0, '#884433'), right = house(8, '#ddccbb');
  const a = fills([left]), b = fills([right]);
  expect(a).toHaveLength(5);
  expect(b).toHaveLength(5);
  expect(a[0].split(':')[0]).not.toBe(b[0].split(':')[0]);
  expect(fills([right, left])).toEqual([...a, ...b].sort());
  expect(fills([left, { ...right, iprRoof: undefined }]).filter(t => a.includes(t))).toEqual(a);
});
