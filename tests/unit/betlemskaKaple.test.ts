import { readFileSync } from 'node:fs';
import { Box3, Mesh, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { betlemskaKaple, CHAPEL_JOIN, CHAPEL_EAVES, CHAPEL_RIDGE } from '../../src/world/betlemskaKaple';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import registry from '../../src/data/iprBuildingTiles.json';
import { decodeIprTile } from '../../src/data/ipr3d';
import { fitIprRoof } from '../../src/world/iprRoof';
import { sampleHeight } from '../../src/world/heightfield';
import { TowerKit } from '../../src/world/towerModels';

const data = (file: string) => readFileSync(new URL(`../../public/data/world/${file}`, import.meta.url));
const site = TOWERS.find(t => t.key === 'betlemskaKaple')!;
const ids = [173149696, 179183377];
const tile = decodeTile(data('t_-1_0.bin'));
const parts = ids.map(id => tile.buildings.find(b => b.id === id)!);
const world = (u: number, v: number) => [
  site.c[0] + Math.cos(site.a) * u - Math.sin(site.a) * v,
  site.c[1] + Math.sin(site.a) * u + Math.cos(site.a) * v,
];

describe('Betlémská kaple', () => {
  it('kolize je přesně v mapovaném půdorysu, střecha nevystupuje na chodník', () => {
    const k = new TowerKit();
    betlemskaKaple(k);
    expect(k.walls).toHaveLength(1);
    k.walls.forEach(({ p, top }, i) => {
      const rec = parts[i];
      expect(p).toHaveLength(rec.p.length + 2);
      expect(top).toBeCloseTo(rec.h);
      for (let j = 0; j < p.length; j += 2) {
        const [x, z] = world(p[j], p[j + 1]);
        const source = j === CHAPEL_JOIN * 2 ? parts[1].p : rec.p;
        const index = j === CHAPEL_JOIN * 2 ? 0 : j > CHAPEL_JOIN * 2 ? j - 2 : j;
        expect(x).toBeCloseTo(source[index], 2);
        expect(z).toBeCloseTo(source[index + 1], 2);
      }
    });
    const body = new Box3().setFromObject(k.group);
    const p = k.walls.flatMap(w => w.p);
    expect(body.min.x).toBeCloseTo(Math.min(...p.filter((_, i) => i % 2 === 0)));
    expect(body.max.z).toBeCloseTo(Math.max(...p.filter((_, i) => i % 2 === 1)));
  });

  it('v detailu i v LOD skryje jen loď a ponechá právě jednu východní část', () => {
    for (const buildings of [tile.buildings, decodeLod(data('lod.bin')).tiles.flatMap(t => t.buildings)]) {
      const local = buildings.filter(b => Math.hypot(b.p[0] - site.c[0], b.p[1] - site.c[1]) < 40);
      expect(local.length).toBeGreaterThan(2);
      expect(local.filter(isHiddenBuilding).map(b => b.id)).toEqual([ids[0]]);
      expect(local.filter(b => b.id === ids[1] && !isHiddenBuilding(b))).toHaveLength(1);
    }
    expect(isHiddenBuilding({ ...parts[0], p: [500, 500, 501, 500, 501, 501] })).toBe(false);
  });

  it('navazuje na slot 4232 v obou LOD bez druhé krytiny nad východní částí', () => {
    const [nave, east] = parts;
    expect(registry['t_-1_0.bin'].filter(b => ids.includes(b.id))).toEqual([{ id: east.id, slot: 4232, iprId: 84959 }]);
    const terrain = decodeTerrain(data('../terrain.bin'));
    const base = (p: ArrayLike<number>) => Math.min(...Array.from({ length: p.length / 2 },
      (_, i) => sampleHeight(terrain, p[i * 2], p[i * 2 + 1])));
    const bytes = Uint8Array.from(data('../ipr-3d/t_-1_0.bin')).buffer;
    const roof = fitIprRoof(east, decodeIprTile(bytes, -1, 0).get(4232)!, base(east.p))!;
    for (const [lod, joins] of [roof.joins, roof.farJoins].entries()) {
      const k = new TowerKit();
      k.lod = lod;
      betlemskaKaple(k);
      const p = k.walls[0].p, j = CHAPEL_JOIN * 2;
      const a = world(p[j], p[j + 1]), b = world(p[j + 2], p[j + 3]);
      const shared = joins.find(edge => Math.hypot(edge.a[0] - b[0], edge.a[2] - b[1]) < 0.001
        && Math.hypot(edge.b[0] - a[0], edge.b[2] - a[1]) < 0.001)!;
      expect(shared).toBeDefined();
      const dx = p[j+2] - p[j], dz = p[j+3] - p[j+1];
      const outward = new Vector3(dz, 0, -dx).normalize();
      k.group.updateMatrixWorld(true);
      for (const t of [.01, .5, .99]) {
        const seam = new Vector3(p[j] + dx*t, 0, p[j+1] + dz*t);
        const above = seam.clone().addScaledVector(outward, .01);
        above.y = 25;
        expect(new Raycaster(above, new Vector3(0, -1, 0)).intersectObject(k.group)).toHaveLength(0);
        seam.y = shared.b[1] + t*(shared.a[1] - shared.b[1]) - base(nave.p);
        const hits = (dy: number) => new Raycaster(seam.clone().addScaledVector(outward, 1)
          .add(new Vector3(0, dy, 0)), outward.clone().negate(), 0, 1.01).intersectObject(k.group);
        expect(hits(.01)).toHaveLength(1);
        expect(hits(-.2)).toHaveLength(0);
      }
    }
  });

  it('v jižním líci je šest zapuštěných otvorů po třech v každé polovině, nikoli novodobé členění 2+3', () => {
    const k = new TowerKit();
    betlemskaKaple(k);
    k.group.updateMatrixWorld(true);
    const depthAt = (fraction: number) => {
      const x = 13.390 + (-15.328 - 13.390) * fraction;
      const ray = new Raycaster(new Vector3(x, 5, 20), new Vector3(0, 0, -1));
      return ray.intersectObject(k.group)[0]?.point.z;
    };
    for (const n of [1, 2, 3, 5, 6, 7]) expect(depthAt(n / 8)).toBeCloseTo(16.731 - 0.42);
    expect(depthAt(0.5)).toBeCloseTo(16.731);
  });

  it('štíty a hřebeny mají stejnou výšku ve všech LOD, plný model má méně než 500 trojúhelníků', () => {
    expect(CHAPEL_EAVES).toBe(10.9);
    expect(CHAPEL_RIDGE).toBeGreaterThan(CHAPEL_EAVES + 4);
    const counts = [0, 1, 2].map(lod => {
      const k = new TowerKit();
      k.lod = lod;
      betlemskaKaple(k);
      expect(new Box3().setFromObject(k.group).max.y).toBeCloseTo(CHAPEL_RIDGE, 4);
      const roof = k.group.children.find(o => o instanceof Mesh && o.material.color.getHexString() === '985342') as Mesh;
      const { position, normal } = roof.geometry.attributes;
      const ridges = new Set<number>();
      for (let i = 0; i < position.count; i++) {
        expect(normal.getY(i)).toBeGreaterThan(0);
        if (position.getY(i) > CHAPEL_RIDGE - 0.001) ridges.add(Math.round(position.getX(i) * 10) / 10);
      }
      expect([...ridges].sort()).toEqual([-8.6, 6.1]);
      return k.group.children.reduce((sum, o) => {
        const g = (o as Mesh).geometry;
        return sum + (g.index?.count ?? g.attributes.position.count) / 3;
      }, 0);
    });
    console.log('Betlémská kaple, trojúhelníky LOD0/1/2:', counts.join(' / '));
    expect(counts[0]).toBeLessThan(500);
    expect(counts[1]).toBeLessThan(counts[0]);
    expect(counts[2]).toBeLessThan(counts[1]);
  });
});
