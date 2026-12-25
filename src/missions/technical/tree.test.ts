import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { job as tree } from './tree.job';
import { Sawdust } from '../../effects/sawdust';
import { sawSpots, trunkHalf, trunkPieces, trunkShade } from './treeModel';
import { ultraTreeGeometry } from './ultraTree';
import type { Weather } from '../../city/Weather';

it('výjezd vyžaduje silný náraz větru; kmen i rozřezané díly mají jednu nečleněnou geometrii', () => {
  const available = (gustSpeed: number) => tree.available({ gustSpeed } as Weather);
  expect([available(13), available(14)]).toEqual([false, true]);
  for (const day of [15, 200]) for (const step of tree.steps.keys()) {
    const g = tree.geometry(step, 8, day), y = g.attributes.position;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect(g.groups).toHaveLength(0);
    // Nic pod vozovkou, nejvýš do výšky auta a jen přes jednu ulici.
    expect(min.y).toBeGreaterThan(-0.12);
    expect([max.y < 2.6, max.x - min.x < 9.5, max.z - min.z < 6]).toEqual([true, true, true]);
    expect(y.count / 3).toBeLessThan(3820);
  }
  // V lednu bez listí.
  expect(tree.geometry(0, 8, 15).attributes.position.count).toBeLessThan(tree.geometry(0, 8, 200).attributes.position.count - 5000);
});

it('světlý řez mají jen skutečné konce kmene; spojené díly neřezaného kmene mají i čela v barvě kůry', () => {
  const pale = (step: number) => {
    const { color, position } = tree.geometry(step, 8, 15).attributes, xs = new Set<number>();
    // nitky lomu u paty mají stejnou barvu dřeva, jsou ale všechny za patou kmene
    for (let i = 0; i < color.count; i++) if (color.getX(i) > 0.5) xs.add(Math.round(position.getX(i) * 2) / 2);
    return xs;
  };
  const inside = (xs: Set<number>) => [...xs].filter(x => Math.abs(x) < 1.5).length;
  expect(inside(pale(0))).toBe(0);
  expect(inside(pale(tree.steps.length - 1))).toBeGreaterThan(0);
});

it('strom v Ultra leží na stejném místě, má řezy lícem ven a větvičky nad vozovkou', () => {
  for (const sawn of [false, true]) {
    const { wood, twigs } = ultraTreeGeometry(8, sawn), simple = tree.geometry(sawn ? 1 : 0, 8, 15);
    for (const g of [wood, twigs, simple]) g.computeBoundingBox();
    const a = wood.boundingBox!, b = simple.boundingBox!;
    expect(a.min.y).toBeGreaterThan(-0.12);
    expect([a.max.y < 2.6, a.max.x - a.min.x < 9.5, a.max.z - a.min.z < 6]).toEqual([true, true, true]);
    expect(Math.abs(a.max.x - b.max.x)).toBeLessThan(0.4);
    expect((wood.attributes.position.count + twigs.index!.count) / 3).toBeLessThan(25000);
    for (const g of [wood, twigs]) expect(g.attributes.position.array.every(Number.isFinite)).toBe(true);
    // Rozřezaný kmen má pět řezů pilou (pata zůstala rozštípnutá) a osm větví po jednom, celý žádný.
    const { aWood, normal } = wood.attributes, cuts = new Map<string, number>(), limbs = new Set<string>();
    let toRoot = 0, toCrown = 0;
    for (let i = 0; i < aWood.count; i += 3) if (aWood.getY(i) === 1) {
      if (aWood.getX(i) < 0.1) { limbs.add(normal.getX(i).toFixed(3)); continue; }
      const n = normal.getX(i);
      cuts.set(n.toFixed(2) + normal.getZ(i).toFixed(2), 1);
      if (n > 0.9) toRoot++; else if (n < -0.9) toCrown++;
    }
    // Trojúhelníky dřeva jsou lícem ven, jinak by z kmene byla vidět vnitřní stěna.
    const p = wood.attributes.position, v = [0, 1, 2].map(() => new Vector3()), n = new Vector3();
    let inside = 0;
    for (let i = 0; i < p.count; i += 3) {
      v.forEach((q, k) => q.fromBufferAttribute(p, i + k));
      n.fromBufferAttribute(normal, i);
      if (v[1].sub(v[0]).cross(v[2].sub(v[0])).dot(n) < -1e-12) inside++;
    }
    expect(inside).toBe(0);
    // Každý díl kmene dosedá na dlažbu na obou koncích.
    const low = new Map<number, number>();
    for (let i = 0; i < p.count; i++) if (aWood.getX(i) > 0.19 && aWood.getY(i) === 0) { const k = Math.round(p.getX(i) * 4); low.set(k, Math.min(low.get(k) ?? 1, p.getY(i))); }
    for (const y of low.values()) { expect(y).toBeGreaterThan(-0.04); expect(y).toBeLessThan(0.015); }
    expect([cuts.size, limbs.size]).toEqual(sawn ? [5, 8] : [0, 0]);
    if (sawn) expect(toCrown / toRoot).toBeCloseTo(1.5);
  }
});

it('piliny leží pod řezy těsně nad skutečným terénem i ve svahu a natočené ulici', () => {
  const h = 0.7, ground = (x: number, z: number) => 5 + x * 0.05 - z * 0.03, spots = sawSpots(trunkHalf(8)), dust = new Sawdust(100, 50, h, spots, ground);
  const p = dust.mesh.geometry.attributes.position, near = spots.map(() => Infinity);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    expect(p.getY(i) + dust.mesh.position.y - ground(100 + x, 50 + z)).toBeCloseTo(0.06);
    // stejné natočení jako model stromu (rotation.y)
    spots.forEach((s, k) => { near[k] = Math.min(near[k], Math.hypot(x - (s.x * Math.cos(h) + s.z * Math.sin(h)), z - (s.z * Math.cos(h) - s.x * Math.sin(h)))); });
  }
  expect(Math.max(...near)).toBeLessThan(0.25);
  expect(dust.mesh.geometry.attributes.normal.getY(0)).toBeGreaterThan(0.9);
});

it('skvrna pod kmenem leží lícem nahoru pod každým dílem a na okrajích mizí', () => {
  for (const sawn of [false, true]) {
    const half = trunkHalf(8), g = trunkShade(half, sawn), p = g.attributes.position, c = g.attributes.color, i = g.index!;
    const v = [0, 1, 2].map(() => new Vector3());
    for (let k = 0; k < i.count; k += 3) {
      v.forEach((q, j) => q.fromBufferAttribute(p, i.getX(k + j)));
      expect(v[1].sub(v[0]).cross(v[2].sub(v[0])).y).toBeGreaterThan(0);
    }
    const chains = sawn ? 3 : 1, rows = p.count / 5 / chains, at = (row: number, k: number) => new Vector3().fromBufferAttribute(p, row * 5 + k);
    expect(rows).toBe(sawn ? 4 : 6);
    for (let r = 0; r < p.count / 5; r++) {
      const end = r % rows === 0 || r % rows === rows - 1;
      expect([0, 1, 2, 3, 4].map(k => c.getW(r * 5 + k) > 0)).toEqual([false, !end, !end, !end, false]);
    }
    // Osa pásu vede oběma konci každého dílu, mezi díly celého kmene není mezera.
    trunkPieces(half, sawn).forEach(({ a, b }, n) => {
      const from = sawn ? n * 4 + 1 : n + 1;
      for (const [q, row] of [[a, from], [b, from + 1]] as const) expect(at(row, 2).setY(0).distanceTo(q.clone().setY(0))).toBeLessThan(0.07);
    });
    expect([c.getW(2), c.getW(p.count - 3)]).toEqual([0, 0]);
  }
});
