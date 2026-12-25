import { describe, it, expect } from 'vitest';
import { BAROQUE_FLAG, buildTileGeometry, buildingStyle, type GeoArrays, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { CHURCH_SOLID_WALL_FLAG, isBaroqueChurch, isChurchBuilding } from '../../src/world/landmarkRules';
import type { BuildingRec } from '../../src/data/types';

// Stěny kostelů (F5 B5, #60): místo pater obytného domu lomená okna v shaderu (aFac.z = −výška okapu), krátké
// stěny bez oken s kresbou zdiva (příznak v aFac.z), sanktusník bez oken i kresby (aFac.y < 0) v barvě krytiny se štíhlým jehlanem.

const placed = (p: number[], extra: Partial<BuildingRec> = {}, base = 10, top = base + 20): PlacedBuilding => ({
  rec: { id: 7, p: new Float32Array(p), h: top - base, ...extra } as unknown as BuildingRec,
  base, top,
});
const build = (b: PlacedBuilding): GeoArrays => buildTileGeometry([b], () => false)!;
/** aFac vrcholů stěn (vodorovná normála) */
function walls(g: GeoArrays): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < g.normal.length / 3; i++) {
    if (g.normal[i * 3 + 1] !== 0) continue; // stěny mají normálu přesně vodorovnou
    out.push([g.extra[i * 4], g.extra[i * 4 + 1], g.extra[i * 4 + 2]]);
  }
  return out;
}
const RECT = [0, 0, 30, 0, 30, 12, 0, 12];

describe('stěny kostelů', () => {
  it('kostel podle typu i podle jména části lodi památky', () => {
    expect(isChurchBuilding({ t: 'church' })).toBe(true);
    expect(isChurchBuilding({ t: 'cathedral' })).toBe(true);
    expect(isChurchBuilding({ t: 'chapel' })).toBe(true);
    expect(isChurchBuilding({ t: 'yes', name: 'Matka Boží před Týnem' })).toBe(true);
    expect(isChurchBuilding({ t: 'yes', name: 'Katedrála svatého Víta, Václava a Vojtěcha' })).toBe(true);
    expect(isChurchBuilding({ t: 'yes', name: 'svatý Petr a Pavel' })).toBe(true);
    expect(isChurchBuilding({ t: 'residential' })).toBe(false);
    expect(isChurchBuilding({ t: 'yes', name: 'Týnská škola' })).toBe(false);
  });

  it('obytný dům má aFac.z = délka stěny, kostel −výška okapu', () => {
    const house = walls(build(placed(RECT, { t: 'residential' })));
    expect(house.every(([, , w]) => w >= 0)).toBe(true);
    const church = walls(build(placed(RECT, { t: 'church', roof: 'flat' })));
    expect(church.length).toBeGreaterThan(0);
    for (const [, , w] of church) expect(w).toBeCloseTo(-20, 4); // plochá střecha: okap = vrchol 20 m nad terénem
  });

  it('části barokního kostela (sv. Mikuláš) mají příznak baroka v aFac.z', () => {
    const lesser = RECT.map((v, i) => v + (i % 2 ? -50 : -1310));
    const named = { t: 'yes', name: 'svatý Mikuláš', p: lesser };
    expect(isChurchBuilding(named)).toBe(true);
    expect(isBaroqueChurch(named)).toBe(true);
    const oldTown = { ...named, p: [-100, -45] };
    expect(isChurchBuilding(oldTown)).toBe(false);
    expect(isBaroqueChurch(oldTown)).toBe(false);
    expect(buildingStyle({ ...named, id: 7, h: 20 }).facade).toBe('#bdb39c');
    expect(buildingStyle({ ...oldTown, p: RECT.map((v, i) => v + (i % 2 ? -45 : -100)), id: 7, h: 20 }).facade).not.toBe('#bdb39c');
    expect(isBaroqueChurch({ name: 'Matka Boží před Týnem' })).toBe(false);
    const part = walls(build(placed(lesser, { t: 'yes', name: 'svatý Mikuláš', roof: 'flat' })));
    expect(part.length).toBeGreaterThan(0);
    for (const [, , w] of part) expect(w).toBeCloseTo(-(20 + BAROQUE_FLAG), 4);
    // gotický kostel příznak nemá
    for (const [, , w] of walls(build(placed(RECT, { t: 'yes', name: 'Matka Boží před Týnem', roof: 'flat' })))) expect(w).toBeCloseTo(-20, 4);
  });

  it('krátké stěny kostela jsou bez oken a mají kresbu zdiva (příznak plné stěny v aFac.z)', () => {
    // obdélník 30 × 3 m: dlouhé stěny s okny, krátké (3 m < 4 m) bez
    const g = build(placed([0, 0, 30, 0, 30, 3, 0, 3], { t: 'church', roof: 'flat' }));
    const ws = walls(g);
    const blank = ws.filter(([, , w]) => w <= -CHURCH_SOLID_WALL_FLAG);
    expect(blank.length).toBe(8); // 2 krátké stěny po 4 vrcholech
    for (const [, , w] of blank) expect(w).toBeCloseTo(-(20 + CHURCH_SOLID_WALL_FLAG), 3);
    expect(ws.some(([, v]) => v === -1)).toBe(false);
    expect(ws.filter(([, , w]) => Math.abs(w + 20) < 1e-3)).toHaveLength(ws.length - 8);
  });

  it('části kostela památky bez barvy v OSM mají kámen, s barvou svou barvu', () => {
    const p = new Float32Array(RECT);
    expect(buildingStyle({ id: 1, h: 20, p, name: 'Katedrála svatého Víta, Václava a Vojtěcha' }).facade).toBe('#bdb39c');
    expect(buildingStyle({ id: 1, h: 20, p, name: 'Katedrála svatého Víta, Václava a Vojtěcha', c: '#52514f' }).facade).toBe('#52514f');
    expect(buildingStyle({ id: 1, h: 20, p }).facade).not.toBe('#bdb39c');
  });

  it('sanktusník: stěny v barvě krytiny, bez oken a jehlan přes půl výšky části', () => {
    // trojúhelník 2,4 m² ve 51–80 m jako sv. Vít 243800050
    const tri = [-1483.7, -377.2, -1486.8, -374.9, -1486.3, -376.8];
    const b = placed(tri, { name: 'Katedrála svatého Víta, Václava a Vojtěcha', roof: 'pyramidal', rc: 'copper', minH: 51 }, 250, 330);
    const g = build(b);
    const ys: number[] = [];
    for (let i = 0; i < g.position.length / 3; i++) ys.push(g.position[i * 3 + 1]);
    const bottom = Math.min(...ys), top = Math.max(...ys);
    expect(bottom).toBeCloseTo(301, 3);
    expect(top).toBeCloseTo(330, 3);
    // okap (vrchol stěn) v půlce výšky části
    let eave = -Infinity;
    for (let i = 0; i < g.normal.length / 3; i++) if (g.normal[i * 3 + 1] === 0) eave = Math.max(eave, g.position[i * 3 + 1]);
    expect(eave).toBeCloseTo(315.5, 3);
    expect(walls(g).every(([, v]) => v === -1)).toBe(true);
    // barva stěn = barva jehlanu (měď), ne bledá omítka
    const iTop = ys.indexOf(top);
    const roofCol = [g.color[iTop * 3], g.color[iTop * 3 + 1], g.color[iTop * 3 + 2]];
    expect(roofCol[1]).toBeGreaterThan(roofCol[0]); // zelenavá
    for (let i = 0; i < g.normal.length / 3; i++) {
      if (g.normal[i * 3 + 1] !== 0) continue;
      expect([g.color[i * 3], g.color[i * 3 + 1], g.color[i * 3 + 2]]).toEqual(roofCol);
    }
  });
});
