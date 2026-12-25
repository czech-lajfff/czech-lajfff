import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { KIND, roadCode } from '../../src/roads/roadGeometry';
import { addCurbs, FAR, freeEnds, JOINED } from '../../src/world/ultra/curbs';

/** pás podél osy z: [střed x, polovina šířky, druh, body z] */
function strips(list: [number, number, number, number[]][], across: [number, number, number][] = []): THREE.BufferGeometry {
  const pos: number[] = [], road: number[] = [], idx: number[] = [];
  const add = (pts: [number, number, number, number][], hw: number, kind: number) => {
    const o = pos.length / 3;
    for (const [x, z, u, v] of pts) { pos.push(x, 0, z); road.push(u, v, hw, roadCode(2, false, 0, false, false, kind)); }
    for (let i = 0; i + 3 < pts.length; i += 2) idx.push(o + i, o + i + 1, o + i + 2, o + i + 1, o + i + 3, o + i + 2);
  };
  for (const [x, hw, kind, zs] of list) add(zs.flatMap((z) => [[x - hw, z, -hw, z], [x + hw, z, hw, z]] as [number, number, number, number][]), hw, kind);
  for (const [z, x0, x1] of across) add([x0, x1].flatMap((x) => [[x, z - 1.6, -1.6, x - x0], [x, z + 1.6, 1.6, x - x0]] as [number, number, number, number][]), 1.6, KIND.zebra);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 4));
  g.setIndex(idx);
  return g;
}
const curb = (g: THREE.BufferGeometry, i: number) => [g.getAttribute('aCurb').getX(i), g.getAttribute('aCurb').getY(i)];

describe('obrubníky Ultra', () => {
  it('volný kraj vozovky má obrubník, přechod ho snižuje a zná svou délku', () => {
    const g = strips([[0, 3, KIND.carriage, [0, 10, 40]]], [[10, -3, 3]]);
    addCurbs([g]);
    expect(curb(g, 0)).toEqual([10, 1]);
    expect(curb(g, 2)[0]).toBeCloseTo(0);
    expect(curb(g, 5)).toEqual([FAR, 1]);
    for (let i = 6; i < 10; i++) expect(curb(g, i)[0]).toBeCloseTo(6);
  });

  it('cesta zná svůj volný konec, napojený konec ani hranice kvadrantu volné nejsou', () => {
    const a = strips([[0, 1.5, KIND.footway, [0, 10, 20]]]), b = strips([[0, 1.5, KIND.footway, [20, 30]]]);
    addCurbs([a, b]);
    expect(curb(a, 0)).toEqual([JOINED, 0]);
    expect(curb(a, 4)).toEqual([JOINED, 20]);
    expect(curb(b, 0)).toEqual([10, JOINED]);
    expect(curb(b, 2)).toEqual([0, JOINED]);
  });

  const tile = (tx: number, tz: number, ...ways: number[][]) => ({ tx, tz, data: { roads: ways.map((p) => ({ p })) } });
  const around = (own: number[][], east: number[][] = []) => [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z) => tile(x, z, ...(x || z ? (x === 1 && !z ? east : []) : own))));

  it('cesta přes hranici dlaždic volný konec nemá, ani když kus hranici přesahuje', () => {
    // úsek 460–530 patří podle středu první dlaždici, zbytek cesty druhé
    const own = [[400, 100, 460, 100, 530, 100]], east = [[530, 100, 600, 100]];
    const at0 = freeEnds(0, 0, around(own, east)), at1 = freeEnds(1, 0, around(own, east).concat([-1, 0, 1].map((z) => tile(2, z))));
    expect([at0(400, 100), at0(530, 100), at1(530, 100), at1(600, 100)]).toEqual([true, false, false, true]);
    const g = strips([[530, 1.5, KIND.footway, [0, 10, 20]]]), h = strips([[530, 1.5, KIND.footway, [20, 40]]]);
    const ways = [tile(0, 0, [530, 0, 530, 10, 530, 20]), ...around([]).filter((t) => t.tx || t.tz)];
    ways.find((t) => t.tx === 1 && !t.tz)!.data.roads.push({ p: [530, 20, 530, 40] });
    addCurbs([g], freeEnds(0, 0, ways)); addCurbs([h], freeEnds(0, 0, ways));
    expect([curb(g, 0)[0], curb(g, 4)[0], curb(h, 0)[1], curb(h, 2)[0]]).toEqual([JOINED, JOINED, JOINED, 0]);
  });

  it('cesta navazující na most, schody nebo uzel jiné cesty volný konec nemá', () => {
    // mosty jsou v seznamu cest dlaždice, ale geometrii silnic nemají
    const isFree = freeEnds(0, 0, around([[100, 100, 150, 100], [150, 100, 180, 100], [100, 90, 100, 100, 100, 110]]));
    expect([isFree(150, 100), isFree(100, 100), isFree(180, 100), isFree(120, 100)]).toEqual([false, false, true, false]);
  });

  it('dokud soused není načtený, konec v jeho dosahu volný není', () => {
    const isFree = freeEnds(0, 0, [tile(0, 0, [470, 250, 200, 250])]);
    expect([isFree(200, 250), isFree.waits]).toEqual([true, undefined]);
    expect([isFree(470, 250), isFree.waits]).toEqual([false, true]);
  });

  it('po načtení souseda se volný konec doplní do téhož atributu', () => {
    const g = strips([[490, 1.5, KIND.footway, [230, 240, 250]]]);
    const ways = [[490, 230, 490, 240, 490, 250]];
    addCurbs([g], freeEnds(0, 0, [tile(0, 0, ...ways)]));
    const attr = g.getAttribute('aCurb') as THREE.BufferAttribute, version = attr.version;
    expect(curb(g, 4)[0]).toBe(JOINED);
    const isFree = freeEnds(0, 0, around(ways));
    addCurbs([g], isFree);
    expect([curb(g, 4)[0], isFree.waits, g.getAttribute('aCurb') === attr, attr.version > version]).toEqual([0, undefined, true, true]);
  });

  it('kraj, za kterým pokračuje další vozovka, obrubník nemá, ani když leží v sousední geometrii', () => {
    const a = strips([[0, 3, KIND.carriage, [0, 20]]]), b = strips([[6, 3, KIND.carriage, [0, 20]]]);
    addCurbs([a, b]);
    expect([0, 1].map((i) => curb(a, i)[1])).toEqual([1, 0]);
    expect([0, 1].map((i) => curb(b, i)[1])).toEqual([0, 1]);
  });

  it('kde už schod v síti je, druhý se nekreslí', () => {
    const g = strips([[0, 3, KIND.carriage, [0, 20]], [3, 0, KIND.curb, [0, 20]]]);
    addCurbs([g]);
    expect([0, 1].map((i) => curb(g, i)[1])).toEqual([1, 0]);
  });

  it('vedle zvednutého ostrůvku a koleje v dlažbě se schod vozovky nekreslí', () => {
    const g = strips([[0, 3, KIND.carriage, [0, 20]], [4, 1, KIND.sidewalk, [0, 20]], [-4.45, 1.45, KIND.tram, [0, 20]]]);
    addCurbs([g]);
    expect([0, 1].map((i) => curb(g, i)[1])).toEqual([0, 0]);
  });
});
