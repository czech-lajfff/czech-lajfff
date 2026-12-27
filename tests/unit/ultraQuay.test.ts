// Kameny nábřeží v Ultra: souřadnice v metrech musí být přesné i tam, kde má břeh za sebou kilometry staničení.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { UV_WRAP } from '../../src/world/embankment';
import { weirWallGeometry } from '../../src/world/weirWallMesh';
import { quayMetres, SCALES } from '../../src/world/ultra/quay';

type Quad = { p: number[][]; uv: number[] };
const build = (quads: Quad[]): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(quads.flatMap((q) => q.p.flat()), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(quads.flatMap((q) => q.uv), 2));
  quayMetres(g);
  return g;
};
/** vodorovný pás náplavky od staničení s0 do s1, stejně jako band() v promenades.ts */
const paving = (s0: number, s1: number, d0: number, d1: number, k = 0.95): Quad => ({ p: [[0, 3, -d0], [s1 - s0, 3, -d0], [s1 - s0, 3, -d1], [0, 3, -d1]], uv: [s0 / k, d0 / k, s1 / k, d0 / k, s1 / k, d1 / k, s0 / k, d1 / k] });
const row = (g: THREE.BufferGeometry, i: number): number[] => [...g.getAttribute('aQuay').array].slice(i * 4, i * 4 + 4);

describe('souřadnice kamenů nábřeží', () => {
  it('dlažba má metry a na desátém kilometru navazuje na další úsek', () => {
    const g = build([paving(10400, 10420, -0.55, 6), paving(10420, 10437, -0.55, 6)]);
    const [a, b, c, d, e] = [0, 1, 2, 3, 4].map((i) => row(g, i));
    expect(b[0] - a[0]).toBeCloseTo(20, 2); expect(c[1] - b[1]).toBeCloseTo(6.55, 4);
    expect(e[0]).toBeCloseTo(b[0], 3); expect(e[1]).toBeCloseTo(a[1], 5);
    expect([a[2], d[2], a[3], a[0] < 1150]).toEqual([0, 0, 1, true]);
  });

  it('zeď má výšku v metrech a kov s dveřmi zůstane bez kamenů', () => {
    const wall: Quad = { p: [[0, 1, 0], [10, 1, 0], [10, 5, 0], [0, 5, 0]], uv: [2000, 1, 2002, 1, 2002, 5, 2000, 5] };
    const iron: Quad = { p: wall.p, uv: [0.1, 0.2, 0.1, 0.2, 0.1, 0.2, 0.1, 0.2] };
    const g = build([wall, iron]);
    expect(row(g, 2)[1]).toBe(5); expect(row(g, 2)[2]).toBeCloseTo(10, 3); expect(row(g, 2)[3]).toBe(2);
    expect(row(g, 5)).toEqual([0, 0, 0, 0]);
  });

  it('zeď v ostrém ohybu má kvádry skutečné délky', () => {
    const g = build([{ p: [[0, 1, 0], [33, 1, 0], [33, 5, 0], [0, 5, 0]], uv: [82, 1, 82.6, 1, 82.6, 5, 82, 5] }]);
    expect(row(g, 1)[0] - row(g, 0)[0]).toBeCloseTo(33, 2); expect(row(g, 2)[2]).toBeCloseTo(33, 2);
  });

  it('koruna zdi má napříč skutečnou šířku na obou koncích', () => {
    const g = build([{ p: [[0, 6, 0], [8, 6, 0], [8, 6, -9], [0, 6, -7]], uv: [100, 0, 102, 0, 102, 5, 100, 5] }]);
    expect([row(g, 0)[1], row(g, 2)[1], row(g, 3)[1]].map((v) => +v.toFixed(3))).toEqual([0, 9, 7]);
  });

  it('koruna na ohybu má skutečné metry mezi všemi rohy a řady u průchodu navazují', () => {
    // vzor koruny leží v rovině podél zdi (embankment.ts, joints): u po 4 m, v po 1,4 m; břeh natočený, zadní hrana delší i kratší
    const t = [Math.cos(0.4), Math.sin(0.4)], uv = ([x, , z]: number[]) => [800 + (x * t[0] + z * t[1]) / 4, (x * t[1] - z * t[0]) / 1.4];
    const at = (x: number, d: number, y = 5) => [x * t[0] + d * t[1], y, x * t[1] - d * t[0]];
    const fans = [[at(0, 0), at(3, 0), at(20, 1.6), at(-20, 1.6)], [at(-20, 1.6), at(20, 1.6), at(26, 7, 5.1), at(-31, 7, 5.1)], [at(0, 0), at(9, 0), at(5, 7), at(4, 7)], [at(0, 0), at(9, 0), at(12, 7), at(3, 7)]];
    const g = build(fans.map((p) => ({ p, uv: p.flatMap(uv) })));
    fans.forEach((p, n) => {
      for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) {
        const a = row(g, n * 4 + i), b = row(g, n * 4 + j), real = Math.hypot(p[i][0] - p[j][0], p[i][2] - p[j][2]);
        expect(a[3]).toBe(1);
        expect(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) / real - 1), `${n} ${i} ${j}`).toBeLessThan(0.01);
      }
    });
    for (const [a, b] of [[3, 4], [2, 5]]) for (let k = 0; k < 2; k++) expect(row(g, a)[k]).toBeCloseTo(row(g, b)[k], 2);
  });

  it('zdi propustí mají kameny v metrech, klády žádné', () => {
    const wall = { kind: 'stone', p: [0, 0, 10, 0, 10, 2, 0, 2], top: [3, 3, 3, 3], water: [1, 1, 1, 1], base: -1, axis: [0, 0, 1, 0] } as unknown as Parameters<typeof weirWallGeometry>[0][number];
    const g = weirWallGeometry([wall]); quayMetres(g, 3);
    const P = g.getAttribute('position'), Q = g.getAttribute('aQuay');
    expect(Q.count).toBe(P.count);
    for (let i = 0; i < P.count; i += 3) for (const [a, b] of [[i, i + 1], [i + 1, i + 2]]) {
      expect(Q.getW(a)).toBeGreaterThan(0);
      expect(Math.hypot(Q.getX(a) - Q.getX(b), Q.getY(a) - Q.getY(b))).toBeCloseTo(Math.hypot(P.getX(a) - P.getX(b), P.getY(a) - P.getY(b), P.getZ(a) - P.getZ(b)), 3);
    }
  });

  it('dlažba náplavky se na ohybu neroztáhne do prken', () => {
    // vpředu 2,7 m, vzadu 26 m (skutečný díl u Čechova mostu); souřadnice jsou podél obou hran stejné
    for (const back of [26, 0.4]) {
      const p = [[0, 3, 0], [2.7, 3, 0], [1.35 + back / 2, 3, -13], [1.35 - back / 2, 3, -13]], u = 212;
      const g = build([{ p, uv: [u, -0.58, u + 2.7 / 0.95, -0.58, u + 2.7 / 0.95, 13.1, u, 13.1] }]);
      for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) {
        const a = row(g, i), b = row(g, j);
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(Math.hypot(...p[i].map((v, k) => v - p[j][k])), 2);
      }
      // roh přesahuje hranu o 0,55 m, staničení platí na hraně samotné (v = 0)
      const a = row(g, 0), b = row(g, 3); expect(a[0] - a[1] * (b[0] - a[0]) / (b[1] - a[1])).toBeCloseTo(u * 0.95, 2);
      expect(row(g, 0)[1]).toBeCloseTo(-0.551, 3); expect(row(g, 2)[1]).toBeGreaterThan(row(g, 1)[1]);
    }
  });

  it('na zlomu hrany zůstanou desky pravoúhlé a řady spojité i mezi pásy', () => {
    // úsek 20 m, oba konce zkosené do osy zlomu; druhý pás navazuje na první
    const strip = (d0: number, d1: number): Quad => {
      const x = (d: number, end: boolean): number => end ? 20 + d * 0.3 : -d * 0.2;
      return { p: [[x(d0, false), 3, -d0], [x(d0, true), 3, -d0], [x(d1, true), 3, -d1], [x(d1, false), 3, -d1]], uv: [100, d0 / 0.95, 100 + 20 / 0.95, d0 / 0.95, 100 + 20 / 0.95, d1 / 0.95, 100, d1 / 0.95] };
    };
    const g = build([strip(0, 5), strip(5, 9)]);
    for (const q of [0, 4]) for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) {
      const a = row(g, q + i), b = row(g, q + j), P = g.getAttribute('position');
      expect(a[0] - b[0]).toBeCloseTo(P.getX(q + i) - P.getX(q + j), 3);
      expect(a[1] - b[1]).toBeCloseTo(P.getZ(q + j) - P.getZ(q + i), 3);
    }
    expect(row(g, 4)[0]).toBeCloseTo(row(g, 3)[0], 3); expect(row(g, 5)[0]).toBeCloseTo(row(g, 2)[0], 3); expect(row(g, 4)[1]).toBeCloseTo(row(g, 3)[1], 3);
    expect(row(g, 0)[0]).toBeCloseTo(95, 3);
  });

  it('zkrácení staničení neposune texturu ani spáry kamenů', () => {
    expect(UV_WRAP % 1).toBe(0);
    for (const scale of SCALES) for (const stone of [1.15, 0.92]) {
      const n = UV_WRAP * scale / stone; expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-9);
    }
  });

  it('sousední body obrazu mají krok bez zaokrouhlení, které dřív rozhazovalo kameny', () => {
    const step = 0.0015, k = 0.95, worst = (at: number): number => {
      let w = 0;
      for (let i = 0; i < 400; i++) w = Math.max(w, Math.abs((Math.fround(at + (i + 1) * step) - Math.fround(at + i * step)) / step - 1));
      return w;
    };
    expect(worst(10400 / k)).toBeGreaterThan(0.25);
    expect(worst(row(build([paving(10400, 10420, -0.55, 6)]), 0)[2])).toBeLessThan(0.001);
  });
});

it('jen označené pásy nájezdu používají i v Ultra čtvercové kostky', () => {
  const ramp = paving(100, 110, 0, 4.6, 0.62);
  ramp.uv = ramp.uv.map((v, i) => i % 2 ? 2 * v : v);
  const g = build([paving(90, 100, 0, 4.6), ramp]);
  g.deleteAttribute("aQuay");
  g.userData.quaySetts = [4];
  quayMetres(g);
  expect(row(g, 0)[3]).toBe(1);
  expect(row(g, 4)[3]).toBe(3);
  expect(row(g, 5)[0] - row(g, 4)[0]).toBeCloseTo(10);
  expect(row(g, 6)[1] - row(g, 5)[1]).toBeCloseTo(4.6);
});
