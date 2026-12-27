import { planBounds } from '../lib/planBounds';
import { describe, expect, it } from 'vitest';
import { pointInRing, ringArea } from '../../src/core/util';
import { coplanarWalls, cutKey, splitWall, type WallItem, type WallPlan } from '../../src/world/coplanarWalls';
import { changedOwners, sharedWallTiles } from '../lib/shared-walls';

const box = (id: number, x0: number, z0: number, x1: number, z1: number, h: number, more: Partial<WallItem> = {}): WallItem => ({
  id, p: [x0, z0, x1, z0, x1, z1, x0, z1], bottom: -3, ground: true, top: h, solid: true, eave: () => h, ...more,
});
/** okap a pata stěny v bodě hrany po rozdělení; null = stěna tu není */
const range = (it: WallItem, plan: WallPlan, k: number, edge: number, s: number, ring = 0): [number, number] | null => {
  const eave = it.eave(ring, edge);
  if (plan.hidden.has(k) || eave === undefined) return null;
  const cut = plan.cuts.get(k)?.get(cutKey(ring, edge))?.find((c) => s > c.s0 && s < c.s1);
  return cut ? cut.from < eave ? [cut.from, eave] : null : [it.bottom, eave];
};

describe('stěny dvou domů v téže rovině', () => {
  it('dům celý uvnitř vyššího domu od země se vynechá', () => {
    const plan = coplanarWalls([box(1, 0, 0, 10, 10, 8), box(2, 0, 0, 20, 10, 15)]);
    expect([...plan.hidden]).toEqual([0]);
    expect(plan.cuts.size).toBe(0);
  });

  it('dům pod částí, která začíná výš, zůstane a část nad ním začíná až na jeho okapu', () => {
    const low = box(1, 0, 0, 10, 10, 8), high = box(2, 0, 0, 10, 10, 20, { bottom: 5, ground: false });
    const plan = coplanarWalls([low, high]);
    expect(plan.hidden.size).toBe(0);
    for (let e = 0; e < 4; e++) {
      expect(range(low, plan, 0, e, 5)).toEqual([-3, 8]);
      expect(range(high, plan, 1, e, 5)).toEqual([8, 20]);
    }
  });

  it('dům pod vyšším s průchodem, podloubím nebo dvorem zůstane', () => {
    expect(coplanarWalls([box(1, 0, 0, 10, 10, 8), box(2, 0, 0, 20, 10, 15, { solid: false })]).hidden.size).toBe(0);
  });

  it('dům v zářezu vyššího souseda zůstane, i když má všechny rohy na jeho obrysu', () => {
    const notch: WallItem = { ...box(2, 0, 0, 1, 1, 15), p: [0, 0, 5, 0, 5, 6, 10, 6, 10, 0, 20, 0, 20, 14, 0, 14] };
    const low = box(1, 5, 0, 10, 6, 8);
    expect(coplanarWalls([low, notch]).hidden.size).toBe(0);
  });

  it('dům s provozovnou uvnitř vyššího zůstane a ustoupí stěna bez provozovny', () => {
    const low = box(1, 0, 0, 10, 10, 8, { shop: (e) => e === 0 }), high = box(2, 0, 0, 20, 10, 15);
    const plan = coplanarWalls([low, high]);
    expect(plan.hidden.size).toBe(0);
    expect(range(low, plan, 0, 0, 5)).toEqual([-3, 8]);
    expect(range(high, plan, 1, 0, 5)).toEqual([8, 15]);
    // výloha na vyšším domě: ustoupí nižší, vyšší má stěnu v celku
    const other = coplanarWalls([box(1, 0, 0, 10, 10, 8), box(2, 0, 0, 20, 12, 15, { solid: false, shop: () => true })]);
    expect(other.cuts.has(1)).toBe(false);
    expect(other.shops.every(([keeps]) => keeps === 2)).toBe(true);
  });

  it('částečný překryv se řeže přesně na hraně a kusy na sebe navazují', () => {
    const plan = coplanarWalls([box(1, 5, 0, 12, 10, 8), box(2, 0, 0, 20, 14, 15)].map((b) => ({ ...b, solid: false })));
    const cuts = plan.cuts.get(1)!.get(cutKey(0, 0))!;
    expect(cuts).toEqual([{ s0: 5, s1: 12, from: 8 }]);
    expect(splitWall(20, cuts, 15)).toEqual([{ s0: 0, s1: 5 }, { s0: 5, s1: 12, from: 8 }, { s0: 12, s1: 20 }]);
    expect(splitWall(20, cuts, 8)).toEqual([{ s0: 0, s1: 5 }, { s0: 12, s1: 20 }]);
  });

  it('stěny zády k sobě (společná zeď sousedů) se nemění', () => {
    const plan = coplanarWalls([box(1, 0, 0, 10, 10, 8), box(2, 10, 0, 20, 10, 15)]);
    expect(plan.hidden.size + plan.cuts.size).toBe(0);
  });
});

describe('celé město', () => {
  const tiles = [...sharedWallTiles()];

  it('za každým vynechaným kusem stěny stojí stěna jiného domu, bez škvíry a nejvýš pár centimetrů vzadu', () => {
    const gaps: string[] = [];
    let checked = 0;
    for (const { file, near, far } of tiles) for (const { items, plan } of [near, far]) {
      const rings = items.map(o => [o.p, ...(o.holes ?? [])].map(planBounds));
      for (const [k, edges] of plan.cuts) for (const [key, cuts] of edges) {
        const it = items[k], [ring, edge] = key.split(':').map(Number), r = ring ? it.holes![ring - 1] : it.p, j = (edge + 1) % (r.length / 2);
        const ax = r[edge * 2], az = r[edge * 2 + 1], len = Math.hypot(r[j * 2] - ax, r[j * 2 + 1] - az), ux = (r[j * 2] - ax) / len, uz = (r[j * 2 + 1] - az) / len;
        const side = (ringArea(r) > 0 ? 1 : -1) * (ring ? -1 : 1), nx = side * uz, nz = -side * ux, eave = it.eave(ring, edge)!;
        for (const c of cuts) for (let q = 0; q <= 8; q++) {
          const s = c.s0 + 1e-3 + (c.s1 - c.s0 - 2e-3) * q / 8, x = ax + ux * s, z = az + uz * s, top = Math.min(c.from, eave);
          checked++;
          // viditelné stěny jiných domů v tomtéž místě musí dohromady krýt celou vynechanou výšku
          const held: [number, number][] = [];
          items.forEach((o, m) => {
            if (m !== k) rings[m].forEach(({ p: g, x0, x1, z0, z1 }, gi) => {
              // Při shodě normál ≥ 0,999 a přesahu 2 mm stačí pro odchylku 0,202 m rezerva 0,21 m.
              if (x < x0 - 0.21 || x > x1 + 0.21 || z < z0 - 0.21 || z > z1 + 0.21) return;
              const gs = (ringArea(g) > 0 ? 1 : -1) * (gi ? -1 : 1);
              for (let e = 0; e < g.length / 2; e++) {
                const f = (e + 1) % (g.length / 2), dx = g[f * 2] - g[e * 2], dz = g[f * 2 + 1] - g[e * 2 + 1], l = Math.hypot(dx, dz);
                if (l < 0.5 || gs * (dz * nx - dx * nz) / l < 0.999) continue;
                const t = ((x - g[e * 2]) * dx + (z - g[e * 2 + 1]) * dz) / l;
                if (t < -2e-3 || t > l + 2e-3) continue;
                const off = (g[e * 2] + dx * t / l - x) * nx + (g[e * 2 + 1] + dz * t / l - z) * nz;
                // uprostřed stěny by krycí stěna dál vzadu nechala na konci řezu štěrbinu, na nároží ji zavře boční stěna
                const inner = (q === 0 && c.s0 > 1e-3) || (q === 8 && c.s1 < len - 1e-3);
                if (off < (inner ? -0.032 : -0.102) || off > 0.202) continue;
                const w = range(o, plan, m, e, Math.min(Math.max(t, 1e-3), l - 1e-3), gi);
                if (w) held.push([o.ground && w[0] === o.bottom ? -Infinity : w[0], w[1]]);
              }
            });
          });
          let up = it.bottom;
          for (const [from, to] of held.sort((p, r1) => p[0] - r1[0])) if (from <= up + 0.02) up = Math.max(up, to);
          if (up < top - 0.01) gaps.push(`${file} dům ${it.id} hrana ${key} v ${s.toFixed(2)} m`);
        }
      }
    }
    expect(checked).toBeGreaterThan(10_000);
    expect(gaps).toEqual([]);
  });

  it('vynechaný dům leží celý uvnitř vyššího domu, který stojí na zemi', () => {
    for (const { near } of tiles) for (const k of near.plan.hidden) {
      const low = near.items[k];
      const cx = low.p[0] + low.p[2], cz = low.p[1] + low.p[3];
      expect(near.items.some((o, m) => m !== k && o.ground && o.solid && o.top >= low.top
        && (pointInRing(cx / 2, cz / 2, o.p) || onEdge(cx / 2, cz / 2, o.p))), String(low.id)).toBe(true);
    }
  });

  it('žádná provozovna nezmizí', () => {
    const gone: string[] = [];
    let shops = 0;
    for (const { near, placed } of tiles) for (const [k, it] of near.items.entries()) {
      const info = placed.find((b) => b.rec.id === it.id && b.rec.p === it.p)!;
      for (const e of info.shopEdges ?? []) {
        shops++;
        const cuts = near.plan.cuts.get(k)?.get(cutKey(0, e));
        if (near.plan.hidden.has(k) || cuts) gone.push(`${it.id}:${e}`);
      }
    }
    expect(shops).toBeGreaterThan(1000);
    expect(gone).toEqual([]);
  });

  it('v dálce je vidět stěna téhož domu jako zblízka', () => {
    expect(tiles.flatMap(({ near, far }) => changedOwners(near, far))).toEqual([]);
  });
});

function onEdge(x: number, z: number, p: ArrayLike<number>): boolean {
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - p[i] - t * dx, z - p[i + 1] - t * dz) < 0.2) return true;
  }
  return false;
}
