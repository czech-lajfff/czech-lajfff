// Střechy Ultra: podrobné komíny, okna a vikýře nahradí kvádry na stejných místech a po vypnutí zmizí.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoofBatch } from '../../src/world/RoofBatch';
import type { RoofDetail } from '../../src/world/roofDetails';
import { RIDGE_MARK, addRoofRidges } from '../../src/world/ultra/roofRidges';
import { chimneyGeometry, dormerGeometry, roofProps, skylightGeometry } from '../../src/world/ultra/roofProps';

const item = (kind: RoofDetail['kind'], x: number): RoofDetail => ({ kind, x, y: 12, z: 3, yaw: 0.4, pitch: 0.7 });

describe('střechy Ultra', () => {
  it('díly mají platné trojúhelníky a normály ven', () => {
    for (const [name, g] of Object.entries({ komín: chimneyGeometry(), okno: skylightGeometry(), vikýř: dormerGeometry() })) {
      const p = g.attributes.position, n = g.attributes.normal;
      expect(p.count / 3, name).toBeLessThan(500);
      for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), name).toBeCloseTo(1, 3);
      expect(g.attributes.aKind.count).toBe(p.count);
    }
    // čelo a stříška vikýře míří ven
    const g = dormerGeometry(), p = g.attributes.position, n = g.attributes.normal;
    let front = 0, up = 0;
    for (let i = 0; i < p.count; i++) { if (n.getZ(i) > 0.99 && p.getZ(i) > 0.7) front++; if (g.attributes.aKind.getX(i) === 2) { expect(n.getY(i)).toBeGreaterThan(0.5); up++; } }
    expect(front).toBeGreaterThan(10);
    expect(up).toBe(12);
  });

  it('přepnutí nahradí kvádry a vrátí je', () => {
    const group = new THREE.Group(), b = new RoofBatch(group), items = [item('chimney', 1), item('chimney', 5), item('dormer', 9)];
    b.update(items);
    const boxes = group.children[0] as THREE.InstancedMesh, count = boxes.count;
    expect(count).toBeGreaterThan(8);
    b.setProps(roofProps());
    const shown = () => group.children.filter((c) => c.visible) as THREE.InstancedMesh[];
    expect(shown().map((m) => [m.name, m.count])).toEqual([['stresni-detaily-chimney', 2], ['stresni-detaily-dormer', 1]]);
    b.update([item('window', 2)]);
    expect(shown().map((m) => m.name)).toEqual(['stresni-detaily-window']);
    b.update(items);
    b.setProps(null);
    expect(group.children).toEqual([boxes]);
    expect(boxes.count).toBe(count);
    expect(boxes.visible).toBe(true);
  });
});

describe('hřebeny střech Ultra', () => {
  /** dvě roviny se společnou hranou podél x ve výšce `top` (sedlo) nebo pod okapem (úžlabí) */
  const saddle = (top: number) => {
    const s = Math.hypot(top, 4), up = 4 / s, out = top / s;
    const position = [0, 0, 4, 10, 0, 4, 10, top, 0, 0, top, 0, 0, 0, -4, 10, 0, -4, 10, top, 0, 0, top, 0];
    const normal = [...Array(4).fill([0, up, out]).flat(), ...Array(4).fill([0, up, -out]).flat()];
    const fac = Array.from({ length: 8 }, () => [0, -2, 5000, 0]).flat(), index = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6];
    const frames = { main: new Float32Array(32), ends: new Float32Array(24) };
    return { count: addRoofRidges(position, normal, fac, index, frames), ...frames };
  };
  it('vzdálenost od hřebene roste po spádu, úhlopříčka čtyřúhelníku hranou není', () => {
    const { count, main } = saddle(3);
    expect(count).toBe(2);
    expect(main[2]).toBe(RIDGE_MARK);
    expect(main[0]).toBeCloseTo(5);        // vrchol u okapu
    expect(main[2 * 4]).toBeCloseTo(0);    // vrchol na hřebeni
    expect(main[1]).toBeGreaterThan(20);   // druhá hrana není
  });
  it('úžlabí hřebenáče nemá', () => { expect(saddle(-3).count).toBe(0); });
  it('vodorovnou plochu lemují jen kraje, za které už nepřesahuje, a dá řadám směr', () => {
    // obrys do L; vnitřní roh nesmí přes plochu táhnout lem
    const ring = [[0, 0], [20, 0], [20, 6], [8, 6], [8, 14], [0, 14]], tris = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5];
    const position = ring.flatMap(([x, z]) => [x, 9, z]), normal = ring.flatMap(() => [0, 1, 0]), fac = ring.flatMap(([x, z]) => [x, z - 15, 5000, 0]);
    const frames = { main: new Float32Array(24), ends: new Float32Array(18) };
    expect(addRoofRidges(position, normal, fac, tris, frames)).toBe(3);
    const [far, near] = [2, 0].map((v) => [frames.main[v * 4], frames.main[v * 4 + 1], frames.ends[v * 3]]);
    expect(near.slice(0, 2)).toEqual([0, 0]);            // roh leží na obou nejdelších krajích
    expect(Math.min(...far)).toBeGreaterThan(-0.01);     // nikde záporná vzdálenost
    expect(frames.main[3]).toBeGreaterThan(0);
    expect(frames.main[3]).toBeLessThan(1);              // víc by znamenalo štít
  });
});
