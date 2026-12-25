import { describe, expect, it } from 'vitest';
import { along, dormerSpots, DORMERS, HALLS, OPENINGS, roofOf, type Hall } from '../../src/world/agnesPlan';
import { TOWERS } from '../../src/world/landmarkRules';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';

describe('Anežský klášter', () => {
  it('každé křídlo má střechu nad stěnami a štít jen tam, kde hřeben končí v líci', () => {
    for (const [key, h] of Object.entries(HALLS) as [string, Hall][]) {
      const { slopes, gables } = roofOf(h);
      expect(slopes.length + gables.length, key).toBe(h.plan.length);
      for (const f of slopes) {
        for (const p of [f.a, f.b]) { expect(p.every(Number.isFinite), key).toBe(true); expect(p[1], key).toBeLessThan(h.eave); expect(p[1], key).toBeGreaterThan(h.eave - 1.2); }
        // plocha je zvenku proti směru hodin, normála tedy míří nahoru
        const [a, b, t] = [f.a, f.b, f.top[0]], up = (b[2] - a[2]) * (t[0] - a[0]) - (b[0] - a[0]) * (t[2] - a[2]);
        expect(up, key).toBeGreaterThan(0);
      }
    }
    expect(roofOf(HALLS.salvator).gables).toHaveLength(0);
    expect(roofOf(HALLS.clares).gables.map((g) => g.edge)).toEqual([2]);
  });

  it('otvory leží na své stěně a pod okapem nebo ve štítu', () => {
    for (const [key, edge, p, y, w, top] of OPENINGS) {
      const h: Hall = HALLS[key], a = h.plan[edge], b = h.plan[(edge + 1) % h.plan.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), s = along(h, edge, p), name = `${key} ${edge} ${p}`;
      expect(s - w / 2, name).toBeGreaterThan(0); expect(s + w / 2, name).toBeLessThan(l); expect(top, name).toBeGreaterThan(y);
      if (!roofOf(h).gables.some((g) => g.edge === edge)) expect(top, name).toBeLessThan(h.eave - 0.4);
    }
    expect(dormerSpots()).toHaveLength(DORMERS.length);
  });

  it('stojí ve světových výškách a daleký zástupce je levný', () => {
    expect(TOWERS.find((t) => t.key === 'agnesConvent')!.datum).toBe(0);
    const tris = [0, 1, 2].map((lod) => { const k = new TowerKit(); k.lod = lod; TOWER_MODELS.agnesConvent(k); let n = 0; k.group.traverse((o) => { const g = (o as { geometry?: { index: { count: number } | null; attributes: { position: { count: number } } } }).geometry; if (g) n += (g.index?.count ?? g.attributes.position.count) / 3; }); return n; });
    expect(tris[0]).toBeLessThan(1800); expect(tris[1]).toBeLessThan(tris[0] * 0.65); expect(tris[2]).toBeLessThan(700);
  });
});
