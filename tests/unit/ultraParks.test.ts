import { describe, expect, it } from 'vitest';
import { TREE_KINDS } from '../../src/world/treeKinds';
import { closeNotches } from '../../src/world/bedShape';
import { pointInRing } from '../../src/core/util';
import { AREA_KINDS } from '../../src/data/worldCodec.mjs';
import { areaMaterial } from '../../src/world/groundPaint';
import { GROUND_MATERIAL } from '../../src/world/groundMaterialMask';
import type { AreaKind } from '../../src/data/types';
import { bedScheme, plantBed, SCHEMES, schemeFor } from '../../src/world/ultra/green/bedPlan';
import { plantGeometry } from '../../src/world/ultra/green/flowerBeds';
import { growHedge, HEDGE_HALF, HEDGE_KINDS, HEDGE_LENGTH, hedgeParts } from '../../src/world/ultra/green/hedge';
import { LEAF_KINDS } from '../../src/world/ultra/green/treeGrow';
import { buildKind } from '../../src/world/ultra/green/treeMesh';

describe('živé ploty Ultra', () => {
  it('mají v shaderu stejné pořadí jako tabulka období', () => {
    expect(LEAF_KINDS).toEqual([...TREE_KINDS]);
  });

  it.each(HEDGE_KINDS)('%s drží obrys zastřiženého plotu', (kind) => {
    const { twigs } = growHedge(kind);
    for (const t of twigs) {
      expect(Math.abs(t.x)).toBeLessThanOrEqual(HEDGE_LENGTH);
      expect(Math.abs(t.z + t.dz * t.len)).toBeLessThan(HEDGE_HALF + 0.2);
      expect(t.y + t.dy * t.len).toBeLessThan(1.2);
    }
    const m = buildKind(kind);
    for (const part of [m.wood, m.twig]) for (const v of part) for (const l of v) expect(l.index.length).toBeGreaterThan(0);
  });

  it('úsek rozdělí na zhruba dvoumetrové díly', () => {
    expect([0.4, 1, 2, 2.6].map(hedgeParts)).toEqual([1, 1, 2, 3]);
  });
});

describe('záhony Ultra', () => {
  const p = new Float32Array([0, 0, 8, 0, 8, 5, 0, 5]), hole = new Float32Array([3, 2, 5, 2, 5, 3, 3, 3]);
  it('sází jen do záhonu, od okraje do středu ve třech pásech', () => {
    const at = plantBed({ id: 4, p, holes: [hole] }), bands = new Set<number>();
    expect(at.length / 4).toBeGreaterThan(200);
    for (let i = 0; i < at.length; i += 4) {
      expect(pointInRing(at[i], at[i + 1], p) && !pointInRing(at[i], at[i + 1], hole)).toBe(true);
      const edge = Math.min(at[i], 8 - at[i], at[i + 1], 5 - at[i + 1]);
      if (at[i + 2] === 2) expect(edge).toBeGreaterThanOrEqual(1.5);
      bands.add(at[i + 2]);
    }
    expect([...bands].sort()).toEqual([0, 1, 2].filter((b) => bands.has(b)));
    expect(bands.size).toBeGreaterThan(1);
    expect(plantBed({ id: 4, p, holes: [hole] })).toEqual(at);
  });

  it('malý zářez v obrysu zaplní, velký roh a obdélník nechá', () => {
    // záhon 899981775 ve Františkánské zahradě a sousední záhon do L
    const bed = Float32Array.of(185.3, 575.3, 189.4, 574.3, 189.9, 575.3, 191.2, 575, 191.2, 574.4, 191.7, 574, 192.4, 574, 192.7, 574.6, 193, 574.5, 198.5, 580.7, 189, 586.2);
    const back = Float32Array.from({ length: bed.length }, (_, i) => bed[bed.length - 2 - (i - (i % 2)) + (i % 2)]);
    for (const p of [bed, back]) {
      const q = closeNotches(p);
      expect(pointInRing(190.6, 574.8, p)).toBe(false);
      expect(pointInRing(190.6, 574.8, q)).toBe(true);
      expect(q.length).toBeLessThan(p.length);
    }
    const corner = Float32Array.of(164.9, 576.4, 168.3, 575.5, 171.9, 589.4, 185.9, 585.5, 186.8, 587.7, 168.7, 598.6);
    expect(closeNotches(corner)).toBe(corner);
    const round = Float32Array.from({ length: 32 }, (_, i) => (i % 2 ? Math.sin : Math.cos)((i - (i % 2)) / 32 * 2 * Math.PI) * 1.5);
    expect(closeNotches(round)).toBe(round);
  });

  it('řez na hranici dlaždice není okraj záhonu', () => {
    // dlaždice končí na x = 500, plochy v ní mají dvoumetrový přesah
    const cut = plantBed({ id: 4, p: new Float32Array([492, 0, 502, 0, 502, 5, 492, 5]), holes: [] });
    const middle: number[] = [];
    for (let i = 0; i < cut.length; i += 4) if (cut[i] > 499 && cut[i + 1] > 2 && cut[i + 1] < 3) middle.push(cut[i + 2]);
    expect(middle.length).toBeGreaterThan(5);
    expect(middle.every((b) => b === 2)).toBe(true);
  });

  it('záhon na hranici dlaždic má v obou dílech stejné osázení', () => {
    for (let id = 1; id < 40; id++) {
      const west = { id, p: Float32Array.of(480, 0, 502, 0, 502, 5, 480, 5) }, east = { id, p: Float32Array.of(498, 0, 520, 0, 520, 5, 498, 5) };
      expect(bedScheme(west, 480, 0, 200)).toBe(bedScheme(east, 498, 0, 200));
    }
  });

  it('v masce materiálů je jako záhon jen záhon, antuka ani guma ne', () => {
    for (const k of AREA_KINDS) {
      const m = areaMaterial({ id: 1, k: k as AreaKind, p: Float32Array.of(0, 0, 9, 0, 9, 9) });
      expect(m === GROUND_MATERIAL.bed, k).toBe(k === 'flowerbed');
    }
  });

  it('osázení se mění podle období i místa, sousední záhony ho mají společné', () => {
    const at = (day: number) => new Set(Array.from({ length: 60 }, (_, i) => schemeFor(i * 130, i * 70, day)));
    for (const [day, list] of [[110, SCHEMES.spring], [190, SCHEMES.summer], [280, SCHEMES.autumn]] as const) {
      expect(at(day).size).toBe(list.length);
      expect(schemeFor(10, 10, day)).toBe(schemeFor(100, 90, day));
    }
  });

  it('rostliny mají platnou a lehkou geometrii, vzdálená čtvrtinovou', () => {
    for (const [far, most] of [[false, 140], [true, 32]] as const) {
      const g = plantGeometry(far), n = g.getAttribute('position').count;
      expect(Math.max(...g.index!.array)).toBeLessThan(n);
      expect(g.index!.count / 3).toBeLessThan(most);
    }
  });
});
