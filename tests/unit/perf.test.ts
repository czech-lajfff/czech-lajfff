import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildLodGeometry, buildLodQuadrants, buildTileGeometry, buildTileQuadrants, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { noiseData } from '../../src/world/Terrain';
import { updateVisibleMatrixWorld } from '../../src/core/matrixUpdate';
import { LOD_DIST, lodLevel, viewFraction } from '../../src/world/viewLod';
import type { BuildingRec } from '../../src/data/types';

const box = (id: number, x: number, z: number, s = 10): PlacedBuilding => {
  const rec = { id, p: [x, z, x + s, z, x + s, z + s, x, z + s], h: 12 } as unknown as BuildingRec;
  return { rec, base: 200, top: 212 };
};

describe('LOD0 budov po kvadrantech', () => {
  it('rozdělí budovy podle středu obálky a zachová geometrii', () => {
    // dlaždice 0..500, střed 250
    const list = [box(1, 10, 10), box(2, 300, 20), box(3, 30, 400), box(4, 400, 400), box(5, 245, 245)];
    const quads = buildTileQuadrants(list, () => false, 250, 250);
    expect(quads).toHaveLength(4);
    // budova 5 (střed 250, 250) padne do kvadrantu x1z1
    const tris = (g: ReturnType<typeof buildTileGeometry>) => (g ? g.index.length / 3 : 0);
    expect(quads.map(tris).reduce((a, b) => a + b, 0)).toBe(tris(buildTileGeometry(list, () => false)));
    expect(tris(quads[3])).toBe(2 * tris(quads[0]));
    // koule kvadrantu je menší než dlaždice
    for (const q of quads) expect(q!.sphere[3]).toBeLessThan(300);
  });
  it('prázdný kvadrant a skryté budovy → null', () => {
    const quads = buildTileQuadrants([box(1, 10, 10), box(2, 300, 300)], (b) => b.id === 2, 250, 250);
    expect(quads[0]).not.toBeNull();
    expect(quads.slice(1)).toEqual([null, null, null]);
  });
});

describe('LOD2 a LOD3 budov po kvadrantech', () => {
  it('přesune celé domy do čtyř dávek bez ztráty nebo změny trojúhelníků', () => {
    const lodBox = (id: number, x: number, z: number, s = 10) => ({
      b: { id, p: Float32Array.of(x, z, x + s, z, x + s, z + s, x, z + s), h: 12 },
      base: 0, tx: 0, tz: 0,
    });
    const list = [lodBox(1, 10, 10), lodBox(2, 300, 20), lodBox(3, 30, 400), lodBox(4, 400, 400)];
    const whole = buildLodGeometry(list)!;
    const quads = buildLodQuadrants(list, 250, 250);
    expect(quads).toHaveLength(4);
    expect(quads.every(Boolean)).toBe(true);
    expect(quads.reduce((n, q) => n + (q?.index.length ?? 0), 0)).toBe(whole.index.length);
    expect(quads.reduce((n, q) => n + (q?.position.length ?? 0), 0)).toBe(whole.position.length);
    const triangles = (g: NonNullable<typeof whole>) => Array.from({ length: g.index.length / 3 }, (_, i) => {
      const points = [0, 1, 2].map(k => {
        const v = g.index[i * 3 + k];
        return [
          ...g.position.slice(v * 3, v * 3 + 3), ...g.normal.slice(v * 3, v * 3 + 3),
          ...g.color.slice(v * 3, v * 3 + 3), ...g.extra.slice(v * 4, v * 4 + 4),
        ].join(',');
      }).sort();
      return points.join('|');
    }).sort();
    expect(quads.flatMap(q => q ? triangles(q) : []).sort()).toEqual(triangles(whole));
    for (const q of quads) for (let i = 0; i < q!.position.length; i += 3) {
      const d = Math.hypot(q!.position[i] - q!.sphere[0], q!.position[i + 1] - q!.sphere[1], q!.position[i + 2] - q!.sphere[2]);
      expect(d).toBeLessThanOrEqual(q!.sphere[3] + 1e-4);
    }
  });
});

describe('LOD vlastních památek', () => {
  it('ponechá plný model do 350 m a siluetu od 1 km', () => {
    expect(LOD_DIST.landmarks).toEqual([350, 1000]);
    expect(lodLevel(350, LOD_DIST.landmarks)).toBe(0);
    expect(lodLevel(351, LOD_DIST.landmarks)).toBe(1);
    expect(lodLevel(1001, LOD_DIST.landmarks)).toBe(2);
  });
});

describe('textura šumu terénu', () => {
  it('je dlaždicová (okraje navazují) a pokrývá rozsah 0–1', () => {
    const cells = 8, ppc = 8, px = cells * ppc;
    const d = noiseData(cells, ppc, 7);
    expect(d.length).toBe(px * px * 4);
    let mn = 255, mx = 0;
    for (let i = 0; i < d.length; i += 4) { mn = Math.min(mn, d[i]); mx = Math.max(mx, d[i]); }
    expect(mx - mn).toBeGreaterThan(120);
    // sloupec px−1 se plynule napojuje na sloupec 0 (rozdíl jako mezi sousedními sloupci uvnitř)
    let edge = 0, inner = 0;
    for (let y = 0; y < px; y++) {
      edge = Math.max(edge, Math.abs(d[(y * px + px - 1) * 4] - d[(y * px) * 4]));
      inner = Math.max(inner, Math.abs(d[(y * px + 10) * 4] - d[(y * px + 11) * 4]));
    }
    expect(edge).toBeLessThan(Math.max(40, inner * 2));
    // kanály jsou nezávislé
    let same = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] === d[i + 1]) same++;
    expect(same / (px * px)).toBeLessThan(0.2);
  });
});

describe('matice jen viditelných podstromů', () => {
  it('přeskočí skryté a po zobrazení je dopočítá i po pohybu rodiče', () => {
    const root = new THREE.Group(), parent = new THREE.Group(), child = new THREE.Mesh();
    root.add(parent); parent.add(child);
    child.position.set(1, 0, 0);
    child.matrixAutoUpdate = false; child.updateMatrix();
    updateVisibleMatrixWorld(root, false);
    expect(child.matrixWorld.elements[12]).toBe(1);
    parent.visible = false;
    parent.position.set(10, 0, 0);
    updateVisibleMatrixWorld(root, false);
    expect(parent.matrixWorld.elements[12]).toBe(0); // skrytý: nepřepočítán
    parent.visible = true;
    updateVisibleMatrixWorld(root, false);
    expect(parent.matrixWorld.elements[12]).toBe(10);
    expect(child.matrixWorld.elements[12]).toBe(11);
    // skrytý potomek statického rodiče, který se mezitím posunul
    child.visible = false;
    parent.position.set(20, 0, 0);
    updateVisibleMatrixWorld(root, false);
    child.visible = true;
    updateVisibleMatrixWorld(root, false);
    expect(child.matrixWorld.elements[12]).toBe(21);
  });
});

describe('dohled z výšky podle kvality', () => {
  it('u země beze změny, z letadla podle dohledu (high 1, medium ~0,78, low 0,6)', () => {
    expect(viewFraction(1400, 2)).toBe(1);
    expect(viewFraction(1800, 300)).toBe(1);
    expect(viewFraction(1400, 300)).toBeCloseTo(1400 / 1800, 6);
    expect(viewFraction(1000, 300)).toBe(0.6);
    expect(viewFraction(1000, 105)).toBeCloseTo(0.8, 6); // v půlce přechodu 60–150 m
  });
});
