import { readFileSync } from 'node:fs';
import { Box3, BufferAttribute, Frustum, Matrix4, Mesh, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { BOTTOM, COLUMN, EDGE, FOOT, HALF, NAVES, RIB_R, RIDGE, feet, frames, hallRoof, ribAt, roofY } from '../../src/world/stationHallPlan';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { Mason, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { fineReach } from '../../src/world/ultra/landmarks/landmarkField';
import { sortRuns, visibleRange } from '../../src/world/ultra/landmarks/runs';

const site = TOWERS.find((t) => t.key === 'stationHall')!, frame = new Matrix4().makeRotationY(-site.a!).setPosition(site.c[0], 0, site.c[1]);
const tiles = [[1, 0], [2, 0], [1, 1], [2, 1]].map(([x, z]) => decodeTile(readFileSync(new URL(`../../public/data/world/t_${x}_${z}.bin`, import.meta.url))));
const kit = (lod: number) => { const k = new TowerKit(); k.lod = lod; TOWER_MODELS.stationHall(k); return k; };
const world = (x: number, z: number): [number, number] => { const e = frame.elements; return [e[0] * x + e[8] * z + e[12], e[2] * x + e[10] * z + e[14]]; };
const local = (X: number, Z: number): [number, number] => { const e = frame.elements, x = X - e[12], z = Z - e[14]; return [e[0] * x + e[2] * z, e[8] * x + e[10] * z]; };

describe('kolejová hala hlavního nádraží', () => {
  it('nahradí obě hrubé lodi z OSM a zastřešení nástupišť nechá být', () => {
    const buildings = tiles.flatMap((t) => t.buildings), hidden = new Set(buildings.filter((b) => site.ids.includes(b.id) && isHiddenBuilding(b)).map((b) => b.id));
    expect(hidden).toEqual(new Set(site.ids));
    for (const id of [446087194, 492398491, 492398493, 492398494, 492398495, 492398496, 492398497, 492398498]) {
      const b = buildings.find((q) => q.id === id)!; expect(isHiddenBuilding(b), String(id)).toBe(false);
      // střechy u čel končí u první a poslední vazby a jsou pod spodním nosníkem čelní stěny
      for (let i = 0; i < b.p.length; i += 2) { const [x, z] = local(b.p[i], b.p[i + 1]); if (Math.abs(z) < 2 * EDGE) expect(Math.abs(x), `${id}: ${x} ${z}`).toBeGreaterThan(HALF - 3.2); }
      if (id !== 446087194) expect(b.h, String(id)).toBeLessThan(BOTTOM - 0.7);
    }
  });

  it('patky nechávají volný průjezd vlakům', () => {
    const rails = tiles.flatMap((t) => t.rails).filter((r) => r.t === 'rail').map((r) => r.p); let nearest = Infinity;
    for (const [x, z] of feet()) for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0, 0.5]) {
      const [X, Z] = world(x + a * FOOT.w, z + b * FOOT.d);
      for (const p of rails) for (let i = 2; i < p.length; i += 2) {
        const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], t = Math.max(0, Math.min(1, ((X - p[i - 2]) * dx + (Z - p[i - 1]) * dz) / (dx * dx + dz * dz || 1)));
        nearest = Math.min(nearest, Math.hypot(X - p[i - 2] - dx * t, Z - p[i - 1] - dz * t));
      }
    }
    expect(feet()).toHaveLength(63); expect(nearest).toBeGreaterThan(2.2);
  });

  it('nad kolejištěm nic nevisí níž než čelní nosník, kolize mají jen patky', () => {
    for (const lod of [0, 1, 2]) {
      const k = kit(lod); expect(k.walls).toHaveLength(63);
      for (const mesh of k.group.children) {
        const p = (mesh as Mesh).geometry.getAttribute('position');
        for (let i = 0; i < p.count; i++) if (p.getY(i) < BOTTOM - 0.71 && Math.min(...[-COLUMN, 0, COLUMN].map((z) => Math.abs(p.getZ(i) - z))) > 1.2) throw new Error(`LOD${lod}: ${p.getX(i)} ${p.getY(i)} ${p.getZ(i)}`);
      }
    }
    const k = kit(0);
    expect(k.crownAt!(0, NAVES[0], 0.6)).toBeUndefined(); expect(k.crownAt!(0, NAVES[0], 30)).toBeCloseTo(roofY(0)); expect(k.crownAt!(HALF + 1, 0, 30)).toBeUndefined();
  });

  it('vnitřní pás vazby se drží pod střechou a dosedá na sokl', () => {
    for (let i = 0; i <= 60; i++) { const [u, y] = ribAt(Math.PI * i / 60); expect(roofY(u) - y, `${u}`).toBeGreaterThan(0.5); }
    expect(ribAt(0, RIB_R)[1]).toBeLessThan(FOOT.top); expect(COLUMN - EDGE - ribAt(0)[0]).toBeCloseTo(0.15, 2);
    expect(frames()).toHaveLength(21); expect(hallRoof(0, 0)).toBeCloseTo(roofY(EDGE));
  });

  it('drží rozpočet trojúhelníků v běžných kvalitách', () => {
    const n = [0, 1, 2].map((lod) => kit(lod).group.children.reduce((s, q) => { const g = (q as Mesh).geometry; return s + (g.index?.count ?? g.getAttribute('position').count) / 3; }, 0));
    console.log('kolejová hala, trojúhelníky LOD0/1/2:', n.join(' / '));
    expect(n[0]).toBeLessThan(4_000); expect(n[1]).toBeLessThan(900); expect(n[2]).toBeLessThan(300);
    const box = new Box3().setFromObject(kit(0).group); expect(box.max.x - box.min.x).toBeCloseTo(2 * HALF, 0); expect(box.max.y).toBeLessThan(roofY(0) + RIDGE + 0.2);
  });

  it('v Ultra zůstane každý pohled do 150 tisíc trojúhelníků a průjezdný profil do 4,65 m zůstane mezi patkami volný', () => {
    const m = new Mason(3); MODELS.stationHall.build(m, new Map()); const model = m.pack(), { runs, fine, near } = MODELS.stationHall;
    const parts = (['base', 'fine'] as const).map((k) => { const g = model[k]!; return { k, r: sortRuns(g, runs!), box: new Box3().setFromBufferAttribute(new BufferAttribute(g.position, 3)), g }; });
    const drawn = (eye: [number, number, number], aim: [number, number, number], fov: number): number => {
      const c = new PerspectiveCamera(fov, 16 / 9, 0.1, 5000); c.position.set(...eye); c.lookAt(...aim); c.updateMatrixWorld();
      const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
      return parts.reduce((s, { k, r, box }) => s + (box.distanceToPoint(c.position) < (k === 'fine' ? fine! : near!) ? visibleRange(r, box, view, c.position.x, k === 'fine' ? fineReach('stationHall') : Infinity)[1] / 3 : 0), 0);
    };
    const views = { nastupiste: drawn([20, 2.3, -30], [90, 6, -12], 72), osou: drawn([112, 2.3, 17], [-100, 8, 17], 72), zhlavi: drawn([170, 6, 10], [80, 9, 0], 50), shora: drawn([120, 60, 90], [20, 8, 0], 50) };
    console.log('kolejová hala v záběru', views, 'celkem', model.triangles);
    const finite = (g: PackedGeometry) => { for (const v of g.position) if (!Number.isFinite(v)) return false; return true; };
    for (const { g } of parts) {
      expect(finite(g)).toBe(true);
      for (let i = 0; i < g.position.length; i += 3) { const [x, y, z] = g.position.subarray(i, i + 3); if (y < 4.65 && Math.min(...[-COLUMN, 0, COLUMN].map((c) => Math.abs(z - c))) > 1.5) throw new Error(`${x} ${y} ${z}`); }
    }
    for (const [k, n] of Object.entries(views)) expect(n, k).toBeLessThan(150_000);
  }, 20_000);
});
