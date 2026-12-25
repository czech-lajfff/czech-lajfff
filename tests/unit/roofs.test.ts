import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FURN_KINDS, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { CELL, LOW, REACH, RoofMap, SIZE, SPAN, STEP, tileRoofs, type Roof } from '../../src/world/roofs';

const rect = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
const full = (m: RoofMap, x = 0, z = 0): RoofMap => { while (m.update(x, z, 50)); return m; };
const byte = (m: RoofMap, x: number, z: number, k: number): number => {
  const w = (v: number) => ((Math.floor(v / CELL) % SIZE) + SIZE) % SIZE;
  return m.data[(w(z) * SIZE + w(x)) * 4 + k];
};

describe('seznam střech', () => {
  it('bere půdorysy domů i s dvorem, stadion ne', () => {
    const t = { infos: [{ rec: { p: rect(0, 0, 20, 20), holes: [rect(5, 5, 15, 15)] }, top: 30 }, { rec: { p: rect(30, 0, 40, 10), t: 'stadium' }, top: 30 }], data: {} };
    const m = new RoofMap(); m.set('a', tileRoofs(t, () => 0)); full(m);
    expect(m.covered(2, 10, 0)).toBe(true);
    expect(m.covered(10, 10, 0)).toBe(false);
    expect(m.covered(35, 5, 0)).toBe(false);
  });
  it('zná kolejovou halu a nástupiště hlavního nádraží, kolej mezi střechami ne', () => {
    const m = new RoofMap();
    for (const k of ['2_1', '2_0', '1_1', '1_0']) {
      const t = decodeTile(unpackWorldSync(readFileSync(`public/data/world/t_${k}.bin`)));
      m.set(k, tileRoofs({ infos: t.buildings.map((rec) => ({ rec, top: rec.h })), data: t }, () => 0));
    }
    full(m, 1040, 520);
    const under = new Set<number>();
    for (let x = 1010; x < 1080; x += 5) for (let z = 480; z < 560; z += 5) if (m.covered(x, z, 0)) under.add(m.topAt(x, z)!);
    expect(under.has(20)).toBe(true);
  });
  it('u přístřešku zastávky otočí střechu s ním', () => {
    const t = { infos: [], data: { furn: [10, 10, FURN_KINDS.indexOf('shelter'), Math.PI / 2] } };
    const m = new RoofMap(); m.set('a', tileRoofs(t, () => 5)); full(m);
    expect(m.covered(10.2, 11.7, 5)).toBe(true);
    expect(m.covered(11.7, 10.2, 5)).toBe(false);
    expect(m.topAt(10.2, 10.2)).toBeCloseTo(7.45);
  });
  it('bere nejvyšší střechu a na střeše samé nic nekryje', () => {
    const m = new RoofMap(); m.set('a', [{ p: rect(0, 0, 10, 10), top: 8 }, { p: rect(0, 0, 5, 10), top: 12 }]); full(m);
    expect(m.topAt(2, 5)).toBe(12);
    expect(m.topAt(8, 5)).toBe(8);
    expect(m.covered(8, 5, 8)).toBe(false);
  });
  it('umí oblouk haly a místo, kde střecha není', () => {
    const arch: Roof = { p: rect(-17, -20, 17, 20), top: (x) => (Math.abs(x) > 15 ? undefined : 19 - x * x / 40) };
    const m = new RoofMap(); m.set('hala', [arch]); full(m);
    expect(m.topAt(0.2, 0)).toBeCloseTo(19, 1);
    expect(m.covered(16.2, 0, 0)).toBe(false);
  });
  it('kryje pod mostem, na mostě ne', () => {
    const m = full(new RoofMap((x) => (Math.abs(x) < 6 ? 11 : null)));
    expect(m.covered(0, 3, 2)).toBe(true);
    expect(m.covered(0, 3, 11)).toBe(false);
    expect(m.covered(9, 3, 2)).toBe(false);
  });
});

describe('mapa střech kolem kamery', () => {
  it('od kraje dovnitř vyschne do metru, i přes hranici polí', () => {
    const m = new RoofMap(); m.set('a', [{ p: rect(-10, -10, 10, 10), top: 6 }]); full(m);
    const row = [-10.25, -9.75, -9.25, -8.75, -0.25, 0.25].map((x) => byte(m, x, 0.25, 0));
    expect(row[0]).toBe(0);
    expect(row[1]).toBeGreaterThan(40); expect(row[1]).toBeLessThan(90);
    expect(row[2]).toBeGreaterThan(row[1]); expect(row[2]).toBeLessThan(255);
    expect(row.slice(3)).toEqual([255, 255, 255]);
  });
  it('výška v bajtech odpovídá střeše', () => {
    const m = new RoofMap(); m.set('a', [{ p: rect(0, 0, 10, 10), top: 214.36 }]); full(m);
    expect((byte(m, 5, 5, 1) * 256 + byte(m, 5, 5, 2)) * STEP + LOW).toBeCloseTo(214.36, 1);
  });
  it('po přejezdu nenechá starou střechu a načtená dlaždice pole obnoví', () => {
    const m = new RoofMap(); m.set('a', [{ p: rect(0, 0, 10, 10), top: 6 }]); full(m);
    full(m, 1000, 0);
    expect(m.topAt(5, 5)).toBeUndefined();
    expect(m.topAt(1029, 5)).toBe(-Infinity); // stejné místo textury jako 5 + 8 · 128
    m.set('b', [{ p: rect(1000, 0, 1010, 10), top: 9 }]);
    expect(m.topAt(1005, 5)).toBe(-Infinity); // do vyplnění platí starý obsah, ne „nevím“
    full(m, 1000, 0);
    expect(m.topAt(1005, 5)).toBe(9);
    m.remove('b');
    expect(m.covered(1005, 5, 0)).toBe(true);
    full(m, 1000, 0);
    expect(m.covered(1005, 5, 0)).toBe(false);
    expect(m.update(1000, 0)).toBe(false);
  });
  it('okraj na terénu jde rovně podle střechy, i šikmé, a při posunu okna se nehne', () => {
    // střecha 12 m široká, stočená o 25°: vzdálenost od její osy
    const a = 25 * Math.PI / 180, ux = Math.cos(a), uz = Math.sin(a), corner = (l: number, w: number) => [l * ux - w * uz, l * uz + w * ux];
    const m = new RoofMap(); m.set('a', [{ p: [corner(-60, -6), corner(60, -6), corner(60, 6), corner(-60, 6)].flat(), top: 6 }]); full(m);
    /** hloubka od kraje, ve které podíl střechy překročí 0,5 */
    const edge = (l: number) => { let d = -2; for (; d < 2; d += 0.02) { const [x, z] = corner(l, 6 - d); if (m.cover(x, z) >= 0.5) break; } return d; };
    m.ground(0, 0);
    const first = Array.from({ length: 60 }, (_, i) => edge(i * 0.5 - 15));
    expect(Math.max(...first)).toBeLessThan(0.15); expect(Math.min(...first)).toBeGreaterThan(-0.15);
    for (let l = -15; l < 15; l++) { const [x, z] = corner(l, 5); expect(m.cover(x, z)).toBeGreaterThan(0.66); }
    m.ground(5, 3);
    first.forEach((d, i) => expect(edge(i * 0.5 - 15)).toBeCloseTo(d, 5));
    const base = m.base.x; m.ground(6, 4);
    expect(m.base.x).toBe(base);
  });
  it('jedno volání udělá jen malý krok a nejbližší pole je první', () => {
    let asked = 0;
    const m = new RoofMap(() => { asked++; return null; }, (x) => x < 0);
    m.update(5, 5, 0);
    expect(asked).toBeLessThanOrEqual(4 * 32);
    let n = 1; while (m.topAt(5, 5) === undefined) { m.update(5, 5, 0); n++; }
    expect(n).toBeLessThanOrEqual(9);
    full(m, 5, 5);
    expect(asked).toBe(SIZE * SIZE / 2); // u polí bez mostu se na mostovku neptá
  });
  it('okno terénu se při plnění nepřepisuje po každém poli a po dokončení odpovídá mapě', () => {
    const m = new RoofMap(); m.set('a', [{ p: rect(-40, -40, 40, 40), top: 6 }]);
    let fills = 0, blocks = 0, last = '';
    for (let v = 0, more = true; more;) { more = m.update(0, 0, 0); m.ground(0, 0); if (m.version !== v) { v = m.version; blocks++; const now = m.nodes.join(); if (now !== last) { fills++; last = now; } } }
    expect(blocks).toBe(64);
    expect(fills).toBeLessThanOrEqual(13);
    for (const [x, z] of [[-39, -39], [39, 39], [0.5, 0.5], [41, 0.5]]) expect(m.cover(x, z) > 0.5).toBe(m.covered(x, z, 0));
  });
  it('po skoku jinam se střechy starého místa neopakují a při chůzi mapa zůstává', () => {
    const m = new RoofMap(); m.set('a', [{ p: rect(-40, -40, 40, 40), top: 6 }]); full(m);
    m.update(SPAN * 3, 0, 0); m.ground(SPAN * 3, 0);
    expect(m.data.every((v) => v === 0)).toBe(true);
    expect(m.nodes.every((v) => v === 0)).toBe(true);
    full(m); m.update(10, 0, 0);
    expect(m.covered(0, 0, 0)).toBe(true);
  });
  it('vzdálenost oka od kraje střechy posouvá srážky ven', () => {
    const m = new RoofMap(); m.set('a', [{ p: rect(-20, -20, 20, 20), top: 6 }]); full(m);
    expect(m.edge(25, 0, 2)).toBeNull();
    expect(m.edge(0, 0, 7)).toBeNull(); // oko nad střechou
    expect(m.edge(19.5, 0, 2)).toBe(0);
    expect(m.edge(15, 0, 2)).toBe(4);
    expect(m.edge(0, 0, 2)).toBe(12);
  });
  it('platí všude do REACH od kamery', () => {
    const m = new RoofMap(); full(m, 7.9, -8.1);
    for (const a of [-REACH, REACH]) { expect(m.topAt(7.9 + a, -8.1)).toBeDefined(); expect(m.topAt(7.9, -8.1 + a)).toBeDefined(); }
  });
});
