import { readFileSync } from 'node:fs';
import { Box3, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { BREVNOV, BREVNOV_BODY, BREVNOV_HEIGHTS, brevnovMargaret, brevnovRoof, outset } from '../../src/world/brevnovMargaret';
import { TOWERS, isHiddenBuilding } from '../../src/world/landmarkRules';
import { TowerKit } from '../../src/world/towerModels';

const site = TOWERS.find((t) => t.key === 'brevnovMargaret')!;
const { buildings } = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(-10, 0)}`, import.meta.url)));
const build = (lod: number) => { const k = new TowerKit(); k.lod = lod; brevnovMargaret(k); return k; };
const local = (p: ArrayLike<number>): [number, number][] => Array.from({ length: p.length / 2 }, (_, i) => {
  const dx = p[i * 2] - site.c[0], dz = p[i * 2 + 1] - site.c[1], c = Math.cos(site.a), s = Math.sin(site.a);
  return [dx * c + dz * s, -dx * s + dz * c];
});

describe('Bazilika sv. Markéty v Břevnově (#1412)', () => {
  it('nahradí kostel s věží, konvent nechá', () => {
    for (const id of site.ids) expect(isHiddenBuilding(buildings.find((b) => b.id === id)!), String(id)).toBe(true);
    for (const id of [77783, 31064714]) expect(isHiddenBuilding(buildings.find((b) => b.id === id)!), String(id)).toBe(false);
  });

  it('stěny sledují půdorys z OSM na 0,8 m a nepřesahují do okolí', () => {
    const k = build(0), near = (p: [number, number], ring: number[]) => {
      let d = Infinity;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length, [x, z, u, v] = [ring[i], ring[i + 1], ring[j] - ring[i], ring[j + 1] - ring[i + 1]];
        const t = Math.max(0, Math.min(1, ((p[0] - x) * u + (p[1] - z) * v) / (u * u + v * v)));
        d = Math.min(d, Math.hypot(p[0] - x - t * u, p[1] - z - t * v));
      }
      return d;
    };
    for (const id of site.ids) for (const p of local(buildings.find((b) => b.id === id)!.p)) {
      expect(Math.min(...k.walls.map((w) => pointInRing(...p, w.p) ? 0 : near(p, w.p))), `${id}: ${p}`).toBeLessThan(0.8);
    }
    const osm = site.ids.map((id) => local(buildings.find((b) => b.id === id)!.p).flat());
    for (const w of k.walls) for (let i = 0; i < w.p.length; i += 2) {
      const p: [number, number] = [w.p[i], w.p[i + 1]];
      expect(Math.min(...osm.map((o) => pointInRing(...p, o) ? 0 : near(p, o))), String(p)).toBeLessThan(0.8);
    }
  });

  it('dveře v průčelí a v prohnutých polích mají před sebou volno', () => {
    const { walls } = build(0), free = (x: number, z: number) => walls.every((w) => !pointInRing(x, z, w.p));
    expect(free(BREVNOV.face - 0.6, BREVNOV.axis)).toBe(true);
    for (const x of BREVNOV.recess) expect(free(x, 3.9)).toBe(true);
  });

  it('střecha vychází z římsy, drží výšku hřebene z IPR a míří vzhůru', () => {
    for (const lod of [0, 1, 2]) {
      const ys = brevnovRoof(lod).flat().map((p) => p[1]);
      expect(Math.min(...ys)).toBeCloseTo(BREVNOV_HEIGHTS.eaves);
      expect(Math.max(...ys)).toBeCloseTo(BREVNOV_HEIGHTS.ridge);
    }
    const out = outset(BREVNOV_BODY, 0.5);
    for (const [x, z] of BREVNOV_BODY) expect(pointInRing(x, z, out.flat()), `${x}, ${z}`).toBe(true);
  });

  it('střecha je lícem ven i na svislé ploše nad odskokem severního okapu', () => {
    for (const lod of [0, 1, 2]) {
      const vertical = brevnovRoof(lod).filter((f) => {
        const [a, b, c] = f.map((p) => new Vector3(...p)), n = b.sub(a).cross(c.sub(a)).normalize();
        expect(n.y).toBeGreaterThan(-1e-6);
        if (n.y < 1e-6) expect(n.x).toBeCloseTo(1);
        return n.y < 1e-6;
      });
      expect(vertical).toHaveLength(1);
      // paprsek z východu se zastaví na svislé ploše, neproletí skrz
      const [x, y, z] = [0, 1, 2].map((i) => vertical[0].reduce((s, p) => s + p[i], 0) / vertical[0].length);
      const meshes = (build(lod).group.children as Mesh[]).map((m) => new Mesh(m.geometry, new MeshBasicMaterial()));
      const [hit] = new Raycaster(new Vector3(x + 0.05, y, z), new Vector3(-1, 0, 0)).intersectObjects(meshes);
      expect(hit?.distance, `LOD${lod}`).toBeCloseTo(0.05);
    }
  });

  it('úrovně drží výšku věže a zjednodušují se, hmota sahá pod terén', () => {
    const tris = [0, 1, 2].map((lod) => {
      const k = build(lod), box = new Box3().setFromObject(k.group);
      expect(box.max.y).toBeCloseTo(BREVNOV_HEIGHTS.cross);
      expect(box.min.y).toBeLessThan(-1);
      return (k.group.children as Mesh[]).reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0);
    });
    expect(tris[0]).toBeLessThan(4300);
    expect(tris[1]).toBeLessThan(1900);
    expect(tris[2]).toBeLessThan(360);
  });
});
