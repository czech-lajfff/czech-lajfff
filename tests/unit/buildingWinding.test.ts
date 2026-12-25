import { Vector3, type Mesh, type BatchedMesh } from 'three';
import { Buildings } from '../../src/world/Buildings';
import { describe, it, expect } from 'vitest';
import { buildTileGeometry, buildLodGeometry, simplifyLodList, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { buildTileLod0, buildTileLod1, buildTileLod2 } from '../../src/world/regionBuildingGeometry';
import type { RegionBuildingsData } from '../../src/data/regionBuildingsCodec.mjs';
import type { BuildingRec, LodBuilding, WorldManifest } from '../../src/data/types';

// Orientace obrysu budov v datech je libovolná (CCW i CW). Přední strana každého trojúhelníku (podle pořadí
// vrcholů, three.js kreslí jen FrontSide) musí mířit ven z budovy a souhlasit s normálou vrcholů.

const rev = (p: number[]): number[] => {
  const o: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]);
  return o;
};

function inRing(p: ArrayLike<number>, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

interface Face { n: [number, number, number]; c: [number, number, number]; vn: [number, number, number] | null }

function faces(g: { position: Float32Array; index: ArrayLike<number>; normal?: Float32Array }): Face[] {
  const P = g.position, out: Face[] = [];
  for (let t = 0; t < g.index.length; t += 3) {
    const [a, b, c] = [g.index[t], g.index[t + 1], g.index[t + 2]];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) continue;
    const cen: [number, number, number] = [0, 1, 2].map((k) => (P[a * 3 + k] + P[b * 3 + k] + P[c * 3 + k]) / 3) as [number, number, number];
    const vn = g.normal ? ([g.normal[a * 3], g.normal[a * 3 + 1], g.normal[a * 3 + 2]] as [number, number, number]) : null;
    out.push({ n: [nx / l, ny / l, nz / l], c: cen, vn });
  }
  return out;
}

/**
 * Každá stěna (vodorovná normála) míří z půdorysu ven (nebo do dvora), střechy nahoru, normály vrcholů
 * souhlasí s pořadím vrcholů. Vrací počet stěn.
 */
function expectOutward(g: { position: Float32Array; index: ArrayLike<number>; normal?: Float32Array } | null, inside: (x: number, z: number) => boolean): number {
  expect(g).not.toBeNull();
  let walls = 0;
  for (const f of faces(g!)) {
    if (f.vn) expect(f.n[0] * f.vn[0] + f.n[1] * f.vn[1] + f.n[2] * f.vn[2]).toBeGreaterThan(0.5);
    if (Math.abs(f.n[1]) < 0.01) {
      walls++;
      // bod kousek před stěnou je mimo budovu, kousek za ní uvnitř
      expect(inside(f.c[0] + f.n[0] * 0.1, f.c[2] + f.n[2] * 0.1)).toBe(false);
      expect(inside(f.c[0] - f.n[0] * 0.1, f.c[2] - f.n[2] * 0.1)).toBe(true);
    } else expect(f.n[1]).toBeGreaterThan(0);
  }
  return walls;
}

// L-půdorys 20 × 20 m (CCW v x, z: kladná plocha ringArea) a dvůr 4 × 4 m (CW)
const L = [0, 0, 20, 0, 20, 10, 10, 10, 10, 20, 0, 20];
const RECT = [0, 0, 30, 0, 30, 20, 0, 20];
const HOLE = [11, 4, 11, 8, 15, 8, 15, 4];

const placed = (p: number[], extra: Partial<BuildingRec> = {}): PlacedBuilding => ({
  rec: { id: 7, p: new Float32Array(p), h: 15, ...extra } as unknown as BuildingRec,
  base: 200, top: 215,
});

describe('orientace stěn budov (CW i CCW obrys)', () => {
  for (const [name, ccw] of [['CCW', true], ['CW', false]] as const) {
    const o = (p: number[]) => (ccw ? p : rev(p));
    it(`LOD0 ${name}: stěny ven, všechny tvary střech nahoru`, () => {
      for (const roof of ['flat', 'hipped', 'gabled']) {
        const b = placed(o(L), { roof });
        expect(expectOutward(buildTileGeometry([b], () => false), (x, z) => inRing(L, x, z))).toBe(12);
      }
      // jehlany a kopule (od hran k těžišti vrcholů) jen na konvexním půdorysu
      for (const roof of ['pyramidal', 'dome', 'spire']) {
        const b = placed(o(RECT), { roof });
        expect(expectOutward(buildTileGeometry([b], () => false), (x, z) => inRing(RECT, x, z))).toBe(8);
      }
    });
    it(`LOD0 ${name}: dvůr s libovolnou orientací má stěny do dvora`, () => {
      for (const holeCcw of [true, false]) {
        const hole = holeCcw === ccw ? rev(HOLE) : HOLE; // obě kombinace orientace obrysu a dvora
        for (const roof of ['flat', 'hipped']) {
          const b = placed(o(RECT), { roof, holes: [new Float32Array(hole)] as unknown as BuildingRec['p'][] });
          const walls = expectOutward(buildTileGeometry([b], () => false), (x, z) => inRing(RECT, x, z) && !inRing(HOLE, x, z));
          expect(walls).toBe(16);
        }
      }
    });
    it(`LOD1 ${name}: šest plochých trojúhelníků střechy, štít jen u sedla`, () => {
      const inside = (x: number, z: number) => inRing(RECT, x, z);
      for (const roof of ['hipped', 'gabled', 'flat']) {
        const b = { id: 2, h: 15, roof, p: new Float32Array(o(RECT)) };
        const g = buildLodGeometry([{ b, base: 200, tx: 0, tz: 0 }], undefined, true)!;
        expect(g.index.length / 3).toBe(roof === 'flat' ? 10 : 14);
        expect(expectOutward(g, inside)).toBe(roof === 'gabled' ? 10 : 8);
        expect(Math.max(...g.position.filter((_, i) => i % 3 === 1))).toBe(215);
      }
    });
    it(`LOD1–LOD3 ${name}: stěny ven, plochá střecha nahoru`, () => {
      const list = [
        { b: { id: 1, h: 15, p: new Float32Array(o(L)) } as LodBuilding, base: 200, tx: 0, tz: 0 },
        { b: { id: 2, h: 15, p: new Float32Array(o(RECT.map((v, i) => (i % 2 ? v + 40 : v)))) } as LodBuilding, base: 200, tx: 0, tz: 0 },
      ];
      const inside = (x: number, z: number) => inRing(L, x, z) || inRing(RECT.map((v, i) => (i % 2 ? v + 40 : v)), x, z);
      expect(expectOutward(buildLodGeometry(list), inside)).toBe(20);
      // LOD2: L nahrazené opsaným čtvercem 20 × 20
      const sq = (x: number, z: number) => (x > 0 && x < 20 && z > 0 && z < 20) || inRing(RECT.map((v, i) => (i % 2 ? v + 40 : v)), x, z);
      expect(expectOutward(buildLodGeometry(simplifyLodList(list, 120)), sq)).toBe(16);
    });
  }

  it('okolí: natočené kvádry mají stěny ven (tri() orientuje podle normály)', () => {
    const d = { x: new Float32Array([0, 50]), z: new Float32Array([0, 0]), l: new Float32Array([20, 30]), w: new Float32Array([10, 25]), a: new Float32Array([0.3, -2.1]), h: new Float32Array([9, 14]), s: new Uint8Array([1, 4]) } as unknown as RegionBuildingsData;
    const base = new Float32Array([100, 100]);
    const rect = (i: number) => {
      const c = Math.cos(d.a[i]), s = Math.sin(d.a[i]);
      return (x: number, z: number) => {
        const dx = x - d.x[i], dz = z - d.z[i];
        return Math.abs(dx * c + dz * s) < d.l[i] / 2 && Math.abs(-dx * s + dz * c) < d.w[i] / 2;
      };
    };
    const inside = (x: number, z: number) => rect(0)(x, z) || rect(1)(x, z);
    expect(expectOutward(buildTileLod0(d, base, 0, 2), inside)).toBeGreaterThan(8);
    expect(expectOutward(buildTileLod1(d, base, 0, 2), inside)).toBe(16);
    expect(expectOutward(buildTileLod2(d, base, 0, 2, 100), inside)).toBe(16);
  });
});

it('přechod dlaždice: obě úrovně jen v krátkém pásmu i při návratu a při chybějícím detailu nevznikne díra', () => {
  const b = new Buildings({ tileSize: 256 } as WorldManifest);
  const rec = { id: 2, h: 15, p: new Float32Array(RECT) };
  const g = buildLodGeometry([{ b: rec, base: 0, tx: 0, tz: 0 }])!;
  const level = { vertices: g.position.length / 3, indices: g.index.length };
  b.initLod(1, [level, level, level]);
  b.addLodTile(0, 0, g, [g, g]);
  b.addTile('0,0', 0, 0, [], [g]);
  const near = b.group.children.find(m => m.name === 'btile:0,0:0') as Mesh;
  const [one, two] = b.lodGroup.children as BatchedMesh[];
  const at = (d: number) => b.updateLod(new Vector3(100, 0, -d), 6000, 700);
  for (const d of [668, 686, 699, 700, 701, 686, 668]) {
    at(d);
    expect([near.visible, one.getVisibleAt(0)]).toEqual([d < 700, d > 672]);
  }
  at(675);
  b.updateDoors(new Vector3(100, 0, -686));
  expect(near.geometry.attributes.lodDoor.getX(0)).toBe(8);
  expect(one.geometry.attributes.lodDoor.getX(0)).toBe(-8);
  b.removeTile('0,0');
  b.updateDoors(new Vector3(100, 0, -686));
  expect(one.geometry.attributes.lodDoor.getX(0)).toBe(0);
  at(684);
  expect(one.getVisibleAt(0)).toBe(true);
  for (const d of [2199, 2200, 2201, 2199]) {
    at(d);
    expect([one.getVisibleAt(0), two.getVisibleAt(0)]).toEqual([d <= 2200, d > 2200]);
  }
});
