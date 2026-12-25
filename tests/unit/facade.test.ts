import { describe, it, expect } from 'vitest';
import { BAY_W, bayCount, cladStyle, facadeStyle, floorCount, FLOOR_H, GABLE_STYLE, HALL_STYLE, jointRises, packFacade, packStreet, shopOpening, STREET_FLAG, STYLE_FLAG, wallRuns } from '../../src/world/facade';
import { buildTileGeometry, type PlacedBuilding } from '../../src/world/buildingGeometry';
import type { BuildingRec } from '../../src/data/types';

// Členění fasád: osy oken podle délky průčelí, patra podle okapu (okno neuřízne nároží ani střecha), štuk podle domu.

const house = (id: number, p: number[], extra: Partial<BuildingRec> = {}): PlacedBuilding => ({
  rec: { id, p: new Float32Array(p), h: 15, t: 'residential', ...extra } as unknown as BuildingRec, base: 0, top: 15,
});
const rect = (x: number, w = 10, d = 14) => [x, 0, x + w, 0, x + w, d, x, d];

describe('osy oken a patra', () => {
  it('rozteč os zůstane kolem 3,1 m a okno se šambránou (1,6 m) se vejde do každé osy', () => {
    for (let len = 2.4; len < 80; len += 0.05) {
      const bay = len / bayCount(len);
      expect(bay).toBeGreaterThanOrEqual(2);
      expect(bay).toBeLessThanOrEqual(BAY_W * 1.51);
    }
  });

  it('uloží výšku chodníku, aniž Float32 ztratí styl nebo výšku okapu po 5 cm', () => {
    const facade = packFacade(24.55, 6);
    expect(packStreet(facade, 0)).toBe(facade);
    for (const [rise, code] of [[0.24, 1], [1.32, 5], [30, 100]]) {
      const field = -Math.fround(packStreet(facade, rise));
      expect(Math.floor(field / STREET_FLAG)).toBe(code);
      expect((field % STREET_FLAG) / 20).toBe(facade);
    }
  });

  it('patra vyplní výšku po okap', () => {
    for (let h = 8; h < 40; h += 0.05) {
      const fh = (h - FLOOR_H) / floorCount(h);
      expect(fh).toBeGreaterThan(FLOOR_H * 0.65);
      expect(fh).toBeLessThan(FLOOR_H * 1.5);
    }
  });
});

describe('výloha v parteru', () => {
  it('má nižší parapet a širší prosklené pole, aniž zabere sousední pilíř', () => {
    const r = shopOpening(1.55, 3.1, false);
    expect(r.y0).toBe(0.34);
    expect(r.y1).toBe(2.98);
    expect(r.u1 - r.u0).toBeGreaterThan(2.8);
    expect(r.u1 - r.u0).toBeLessThan(3.1);
  });
});

describe('průčelí z hran obrysu', () => {
  it('rohy obdélníku dělí průčelí, každé začíná od nuly', () => {
    const r = wallRuns(rect(0));
    expect([...r.start]).toEqual([0, 0, 0, 0]);
    expect([...r.len]).toEqual([10, 14, 10, 14]);
  });

  it('mírně lomená uliční čára je jedno průčelí, i když obrys začíná uprostřed něj', () => {
    // body: střed průčelí (5, −0,3), roh, roh, roh, roh; hrany 0 a 4 tvoří průčelí do ulice
    const r = wallRuns([5, -0.3, 10, 0, 10, 14, 0, 14, 0, 0]);
    const half = Math.hypot(5, 0.3);
    expect(r.start[4]).toBe(0);
    expect(r.start[0]).toBeCloseTo(half, 6);
    expect(r.len[0]).toBeCloseTo(2 * half, 6);
    expect(r.len[4]).toBeCloseTo(2 * half, 6);
    expect(r.start[1]).toBe(0);
  });

  it('kruhový obrys bez rohů je jedno průčelí po celém obvodu', () => {
    const p = Array.from({ length: 32 }, (_, i) => [8 * Math.cos(i * Math.PI / 16), 8 * Math.sin(i * Math.PI / 16)]).flat();
    const r = wallRuns(p);
    for (const l of r.len) expect(l).toBeCloseTo(r.len[0], 9);
    expect(r.len[0]).toBeGreaterThan(49);
  });
});

describe('styl výzdoby', () => {
  it('činžovní domy se střídají, účelové stavby, ploché střechy a nízké domy jsou hladké', () => {
    const n = [0, 0, 0, 0];
    for (let id = 1; id <= 2000; id++) n[facadeStyle({ id, h: 15, t: 'residential' }, 'hipped')]++;
    for (const c of n) expect(c).toBeGreaterThan(250);
    for (let id = 1; id <= 50; id++) {
      expect(facadeStyle({ id, h: 15, t: 'warehouse' }, 'hipped')).toBe(0);
      expect(facadeStyle({ id, h: 15 }, 'flat')).toBe(0);
      expect(facadeStyle({ id, h: 6 }, 'hipped')).toBe(0);
      expect(facadeStyle({ id, h: 15, minH: 4 }, 'hipped')).toBe(0);
    }
  });

  it('kompaktní mlýn se šikmou střechou má omítku a pravidelná okna', () => {
    const mill = { id: 30874525, t: 'industrial', h: 7.6, roof: 'gabled', rm: 'roof_tiles' };
    expect(cladStyle(mill, 'hall', 'gabled', 282)).toBe(0);
    expect(cladStyle({ ...mill, rm: 'metal' }, 'hall', 'gabled', 282)).toBe(HALL_STYLE);
    expect(cladStyle({ ...mill, built: '2002-04-03' }, 'hall', 'gabled', 282)).toBe(HALL_STYLE);
    expect(cladStyle({ ...mill, roof: 'flat' }, 'hall', 'flat', 282)).toBe(HALL_STYLE);
    expect(cladStyle(mill, 'hall', 'gabled', 1200)).toBe(HALL_STYLE);
  });

  it('okap a styl se z aFac.w dají přečíst zpět', () => {
    const w = packFacade(14.23, 3, true);
    expect(Math.floor(w / STYLE_FLAG)).toBe(3 + GABLE_STYLE);
    expect(w % STYLE_FLAG).toBeCloseTo(14.25, 6);
  });
});

describe('geometrie', () => {
  it('nízký plášť nad svažitým terénem nemá kreslené dveře a okna', () => {
    const b = house(42, rect(0), { h: 2, roof: 'flat' });
    b.top = 4;
    const g = buildTileGeometry([b], () => false)!;
    let walls = 0;
    for (let i = 0; i < g.position.length / 3; i++) {
      if (g.normal[i * 3 + 1] !== 0) continue;
      walls++;
      expect(g.extra[i * 4 + 2]).toBe(0);
    }
    expect(walls).toBeGreaterThan(0);
  });

  it('velká dlaždice: každý vrchol stěny má délku průčelí i okap (bufery rostou pro 4 složky)', () => {
    const list = Array.from({ length: 400 }, (_, i) => house(i + 1, rect(i * 12)));
    const g = buildTileGeometry(list, () => false)!;
    const n = g.position.length / 3;
    expect(g.extra.length).toBe(n * 4);
    let walls = 0;
    for (let i = 0; i < n; i++) {
      if (g.normal[i * 3 + 1] !== 0) continue;
      walls++;
      expect([10, 14]).toContain(Math.round(g.extra[i * 4 + 2]));
      expect(g.extra[i * 4 + 3] % STYLE_FLAG).toBeGreaterThan(5);
      expect(g.extra[i * 4]).toBeLessThanOrEqual(g.extra[i * 4 + 2] + 0.03);
    }
    expect(walls).toBe(400 * 16);
  });
});

describe('okno na lomu průčelí', () => {
  // mírný lom v půlce průčelí, chodník stoupá jen za ním
  const p = [0, 0, 10.9, 0, 21, 0.4, 21, 12, 0, 12], runs = wallRuns(p);
  const heights = (rise: number[]) => (i: number) => rise[i];
  it('rovný chodník ani lom mezi okny nemění', () => {
    expect(runs.start[1]).toBeGreaterThan(10);
    expect(jointRises(p, runs, () => 1.5, () => 20).size).toBe(0);
    const between = [0, 0, 9.3, 0, 21, 0.4, 21, 12, 0, 12];
    for (const eave of [6, 14, 24]) expect(jointRises(between, wallRuns(between), heights([0, 0.5, 2, 2, 0]), () => eave).size).toBe(0);
  });
  it('posune jen roh, který by okno přeřízl, a podruhé už nic nenajde', () => {
    let found = 0;
    for (let a = 0; a <= 3; a += 0.25) for (let s = 0; s <= 3; s += 0.25) for (let e = 0; e <= 3; e += 0.25) for (const eave of [10, 14, 18, 24]) {
      const fixed = jointRises(p, runs, heights([a, s, e, e, a]), () => eave);
      if (!fixed.size) continue;
      found++;
      expect([...fixed.keys()]).toEqual([1]);
      expect(Math.abs(fixed.get(1)! - s)).toBe(0.25);
      expect(fixed.get(1)!).toBeLessThanOrEqual(Math.max(a, s, e));
      expect(jointRises(p, runs, heights([a, fixed.get(1)!, e, e, a]), () => eave).size).toBe(0);
    }
    expect(found).toBeGreaterThan(0);
  });
  it('zdvojený bod je jeden roh a po posunu nezůstane přeříznutý ani sousední lom', () => {
    const twin = [0, 0, 10.9, 0, 10.9, 0.01, 21, 0.4, 21, 12, 0, 12], two = [0, 0, 7.7, 0, 14.1, 0.2, 21, 0.6, 21, 12, 0, 12];
    let twins = 0, moved = 0;
    for (let a = 0; a <= 2; a += 0.25) for (let s = 0; s <= 2; s += 0.25) for (let e = 0; e <= 2; e += 0.25) for (const eave of [10, 14, 18, 24]) {
      const fixed = jointRises(twin, wallRuns(twin), heights([a, s, s, e, e, a]), () => eave);
      if (fixed.size) { twins++; expect(fixed.get(1)).toBe(fixed.get(2)); }
      const runs2 = wallRuns(two), start = [a, s, e, a, a, a], joints = jointRises(two, runs2, heights(start), () => eave);
      if (!joints.size) continue;
      moved++;
      for (const [i, h] of joints) expect(Math.abs(h - start[i])).toBe(0.25);
    }
    expect([twins > 0, moved > 0]).toEqual([true, true]);
  });
});
