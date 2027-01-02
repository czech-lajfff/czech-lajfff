// Mobiliář z OSM (#213): druhy podle tagů, natočení k cestě, odsun z vozovky, kolizní obdélník a modely.
import { describe, it, expect } from 'vitest';
// @ts-expect-error pipeline je čisté JS bez typů
import { furnitureKind, osmDirection, placeFurniture, placeShelter, shelterUnits, SegIndex, SHELTER_SETBACK } from '../../tools/lib/furniture.mjs';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { FURN, FURN_FOOT, furnitureGeometry, furnitureMeshes } from '../../src/city/furnitureModels';
import { fullModelRadius, FURN_NEAR_M, REBUILD_M } from '../../src/city/StreetFurniture';
import { footSegs } from '../../src/city/StreetFurniture';
import { osmFurniture } from '../../src/physics/propLogic';
import { triCount } from '../../src/vehicles/colorGeo';

const K = (k: string) => FURN_KINDS.indexOf(k);

describe('mobiliář: druh podle tagů', () => {
  it('rozpozná druhy a vynechá kryté kolárny a sběrné dvory', () => {
    expect(furnitureKind({ amenity: 'bench' })).toBe(K('bench'));
    expect(furnitureKind({ amenity: 'waste_basket' })).toBe(K('waste_basket'));
    expect(furnitureKind({ barrier: 'bollard' })).toBe(K('bollard'));
    expect(furnitureKind({ advertising: 'column' })).toBe(K('advertising_column'));
    expect(furnitureKind({ leisure: 'picnic_table' })).toBe(K('picnic_table'));
    expect(furnitureKind({ amenity: 'drinking_water' })).toBe(K('drinking_water'));
    expect(furnitureKind({ amenity: 'recycling', recycling_type: 'container' })).toBe(K('recycling'));
    expect(furnitureKind({ amenity: 'recycling', recycling_type: 'centre' })).toBe(-1);
    expect(furnitureKind({ amenity: 'bicycle_parking', bicycle_parking: 'stands' })).toBe(K('bicycle_parking'));
    expect(furnitureKind({ amenity: 'bicycle_parking', bicycle_parking: 'shed' })).toBe(-1);
    expect(furnitureKind({ amenity: 'bicycle_parking', covered: 'yes' })).toBe(-1);
    expect(furnitureKind({ amenity: 'cafe' })).toBe(-1);
    expect(furnitureKind({ amenity: 'shelter', shelter_type: 'public_transport' })).toBe(K('shelter'));
    expect(furnitureKind({ amenity: 'shelter', shelter_type: 'picnic_shelter' })).toBe(-1);
    expect(furnitureKind(undefined)).toBe(-1);
  });
  it('druhy v kódu hry odpovídají formátu dat', () => {
    expect(FURN).toEqual(FURN_KINDS);
  });
});

describe('mobiliář: umístění', () => {
  it('direction z OSM: sever = −z, východ = +x (model hledí do +z)', () => {
    const dir = (d: string) => { const h = osmDirection(d)!; return [Math.round(Math.sin(h) * 100) / 100, Math.round(Math.cos(h) * 100) / 100]; };
    expect(dir('0')).toEqual([0, -1]);
    expect(dir('90')).toEqual([1, 0]);
    expect(dir('180')).toEqual([0, 1]);
    expect(osmDirection('NE')).toBeNull();
    expect(osmDirection(undefined)).toBeNull();
  });
  it('lavička u cesty k ní hledí, lavička na vozovce se odsune na okraj', () => {
    const roads = new SegIndex();
    roads.add([0, 0, 100, 0], 4, true); // vozovka podél x, polovina šířky 4 m
    const [x, z, h] = placeFurniture(50, 6, K('bench'), {}, roads);
    expect([x, z]).toEqual([50, 6]);
    // hledí k cestě: −z
    expect(Math.cos(h)).toBeCloseTo(-1, 5);
    const [x2, z2] = placeFurniture(30, -2, K('bench'), {}, roads);
    expect(x2).toBe(30);
    expect(z2).toBeCloseTo(-4.6, 5);
    // sloupek na vozovce zůstane (zábrana v ústí ulice)
    expect(placeFurniture(30, -2, K('bollard'), {}, roads).slice(0, 2)).toEqual([30, -2]);
  });
  it('na pěší cestě se lavička neodsouvá a stojí podél ní', () => {
    const roads = new SegIndex();
    roads.add([0, 0, 0, 100], 3, false);
    const [x, z, h] = placeFurniture(0, 40, K('bench'), {}, roads);
    expect([x, z]).toEqual([0, 40]);
    // podél cesty v ose z: lavička hledí kolmo (±x)
    expect(Math.abs(Math.sin(h))).toBeCloseTo(1, 5);
  });
});

describe('přístřešky zastávek', () => {
  const roads = new SegIndex();
  roads.add([0, 0, 100, 0], 4, true);
  it('stojí za pruhem chodců, otevřenou stranou k silnici', () => {
    const [x, z, h] = placeShelter(50, 5, roads, () => false);
    expect(x).toBe(50);
    expect(Math.abs(z - (4 + SHELTER_SETBACK))).toBeLessThan(0.06);
    // model hledí do +z: k silnici = −z
    expect(Math.cos(h)).toBeCloseTo(-1, 5);
    // na druhé straně silnice hledí do +z
    const [, z2, h2] = placeShelter(50, -3, roads, () => false);
    expect(Math.abs(z2 - (-4 - SHELTER_SETBACK))).toBeLessThan(0.06);
    expect(Math.cos(h2)).toBeCloseTo(1, 5);
    // dál od silnice zůstane na místě
    expect(placeShelter(50, 12, roads, () => false).slice(0, 2)).toEqual([50, 12]);
  });
  it('kde by za chodníkem stál v domě, zůstane u obrubníku', () => {
    const [, z] = placeShelter(50, 4.5, roads, (_x: number, pz: number) => pz > 6);
    expect(z).toBeGreaterThanOrEqual(4.9);
    expect(z).toBeLessThan(6);
  });
  it('na ostrůvku mezi kolejí a jízdním pásem zůstane na ostrůvku, otevřený ke koleji', () => {
    // pás v kolejích (osa z = 0, šířka 6), kolej z = 1,5, ostrůvek 3–6, vedlejší pás s osou z = 8 a šířkou 4
    const roads = new SegIndex(), tracks = new SegIndex();
    roads.add([0, 0, 100, 0], 3, true); roads.add([0, 8, 100, 8], 2, true); tracks.add([0, 1.5, 100, 1.5], 0, false);
    const [x, z, h] = placeShelter(50, 5, roads, () => false, tracks);
    expect(x).toBe(50);
    expect(z - 0.75).toBeGreaterThanOrEqual(3); expect(z + 0.75).toBeLessThanOrEqual(6);
    expect(Math.cos(h)).toBeCloseTo(-1, 5);
  });
  it('obrys: modely po 4 m podél delší strany', () => {
    // 9 × 1,5 m podél x → dva modely
    const u = shelterUnits([0, 0, 9, 0, 9, 1.5, 0, 1.5, 0, 0]);
    expect(u.length).toBe(4);
    expect(u[1]).toBeCloseTo(u[3], 5);
    expect(Math.abs(u[2] - u[0])).toBeCloseTo(4.2, 5);
    expect((u[0] + u[2]) / 2).toBeCloseTo(4.5, 5);
    expect(shelterUnits([0, 0, 3, 0, 3, 1.5, 0, 1.5, 0, 0]).length).toBe(2);
  });
  it('kolize: přední strana je otevřená', () => {
    const s = footSegs(0, 0, 0, ...FURN_FOOT.shelter.slice(0, 2) as [number, number], 0, 2.5);
    s.splice(2, 1);
    // žádná úsečka na přední straně (z = +hz)
    expect(s.some((q) => q.az > 0.7 && q.bz > 0.7)).toBe(false);
    expect(s.length).toBe(3);
  });
});

describe('mobiliář: kolize a modely', () => {
  it('kolizní obdélník otočený o 90° má rozměry prohozené', () => {
    const s = footSegs(10, 20, Math.PI / 2, 1, 0.25, 0, 1);
    expect(s.length).toBe(4);
    const xs = s.flatMap((q) => [q.ax, q.bx]), zs = s.flatMap((q) => [q.az, q.bz]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.5, 5);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(2, 5);
  });
  it('stůl na ping-pong má skutečnou plochu, přesah sítě a výšku', () => {
    const table = furnitureGeometry('table_tennis');
    table.computeBoundingBox();
    const b = table.boundingBox!;
    expect(b.max.x - b.min.x).toBeCloseTo(1.83, 4);
    expect(b.max.z - b.min.z).toBeCloseTo(2.74, 4);
    expect(b.min.y).toBeCloseTo(0, 4);
    expect(b.max.y).toBeCloseTo(0.9125, 4);
  });
  it('modely: stropy trojúhelníků, stojí na zemi, vejdou se do půdorysu', () => {
    const CAP: Record<string, number> = { bench: 150, waste_basket: 88, bollard: 48, bicycle_parking: 90, drinking_water: 60, advertising_column: 120, picnic_table: 96, recycling: 96, shelter: 160, cafe_table: 240, parasol: 48, planter: 24, table_tennis: 144 };
    for (const k of FURN) {
      const g = furnitureGeometry(k);
      expect(triCount(g), k).toBeLessThanOrEqual(CAP[k]);
      g.computeBoundingBox();
      const b = g.boundingBox!, [hx, hz] = FURN_FOOT[k];
      expect(b.min.y, k).toBeGreaterThanOrEqual(-0.01);
      expect(b.min.y, k).toBeLessThan(0.15);
      // stříška slunečníku je nad hlavou, kolizi má jen tyč
      if (k === 'parasol') continue;
      if (hx > 0) expect(Math.max(-b.min.x, b.max.x), k).toBeLessThanOrEqual(hx * 1.25);
      if (hz > 0) expect(Math.max(-b.min.z, b.max.z), k).toBeLessThanOrEqual(hz * 1.5);
    }
    for (const m of furnitureMeshes()) expect(m.pos.length).toBe(m.col.length);
    // sklo jen u přístřešku a jen v plném modelu
    expect(furnitureMeshes().filter((m) => m.glass).length).toBe(1);
    expect(furnitureMeshes()[FURN.indexOf('shelter')].glass!.verts).toBe(72);
    expect(furnitureMeshes(1).some((m) => m.glass)).toBe(false);
    // hrubý model na dálku: nejvýš 48 trojúhelníků (lavička ze 100+), nejvýš jako plný, stejná výška ±15 %
    for (const k of FURN) {
      const far = furnitureGeometry(k, 1), full = furnitureGeometry(k);
      expect(triCount(far), k).toBeLessThanOrEqual(Math.min(48, triCount(full)));
      far.computeBoundingBox(); full.computeBoundingBox();
      expect(far.boundingBox!.max.y / full.boundingBox!.max.y, k).toBeGreaterThan(0.85);
      expect(far.boundingBox!.max.y / full.boundingBox!.max.y, k).toBeLessThan(1.15);
    }
  });
  it('drobné objekty: kde jsou lavičky nebo koše z OSM, náhodné se nepřidávají', () => {
    expect(osmFurniture(new Float32Array([0, 0, 0, 0, 1, 1, 2, 0]))).toEqual({ bench: true, bin: false });
    expect(osmFurniture(new Float32Array([0, 0, 1, 0]))).toEqual({ bench: false, bin: true });
    expect(osmFurniture(undefined)).toEqual({ bench: false, bin: false });
  });
});

describe('zblízka celý mobiliář', () => {
  it('lavičky, koše, stojany, pítka a stoly mají plný model do 20 m od kamery i těsně před přestavbou', () => {
    for (const k of ['bench', 'waste_basket', 'bicycle_parking', 'drinking_water', 'picnic_table', 'table_tennis'] as const)
      expect(fullModelRadius(k) - REBUILD_M).toBeGreaterThanOrEqual(20);
    expect(fullModelRadius('bollard')).toBe(FURN_NEAR_M);
  });

  it('přístřešek, kontejnery a reklamní sloup drží plný model do 35 m od středu přestavby', () => {
    for (const k of ['shelter', 'recycling', 'advertising_column'] as const) expect(fullModelRadius(k)).toBe(35);
  });

  it('hrubá zahrádka: z žádného směru nezmizí nohy stolku ani židlí', () => {
    const p = furnitureGeometry('cafe_table', 1).getAttribute('position'), n = furnitureGeometry('cafe_table', 1).getAttribute('normal');
    // podpěry po skupinách (stolek, levá a pravá židle): svislé plochy končící pod sedákem nebo deskou
    const groups = new Map<number, number[][]>();
    for (let i = 0; i < p.count; i += 3) {
      const ys = [0, 1, 2].map((k) => p.getY(i + k));
      if (Math.min(...ys) > 0.01 || Math.abs(n.getY(i)) > 0.5) continue;
      const side = Math.round((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3 / 0.62);
      groups.set(side, [...groups.get(side) ?? [], [n.getX(i), n.getZ(i)]]);
    }
    expect([...groups.keys()].sort()).toEqual([-1, 0, 1]);
    for (const [side, normals] of groups) for (let a = 0; a < 360; a += 5) {
      const dx = Math.sin((a * Math.PI) / 180), dz = Math.cos((a * Math.PI) / 180);
      // aspoň jedna plocha je k pozorovateli natočená pod méně než 46°
      expect(Math.max(...normals.map(([x, z]) => x * dx + z * dz)), `skupina ${side}, ${a}°`).toBeGreaterThan(0.69);
    }
  });

  it('hrubý přístřešek má pod střechou jen čtyři rohové sloupky a panel, žádné stěny', () => {
    const p = furnitureGeometry('shelter', 1).getAttribute('position');
    // trojúhelníky, které nejsou střecha (nad 2,39 m), leží u bočních stran: uprostřed je vidět skrz
    for (let i = 0; i < p.count; i += 3) {
      const ys = [p.getY(i), p.getY(i + 1), p.getY(i + 2)], xs = [p.getX(i), p.getX(i + 1), p.getX(i + 2)];
      if (Math.min(...ys) < 2.39) expect(Math.min(...xs.map(Math.abs))).toBeGreaterThan(1.8);
    }
  });

  it('opěradlo hrubé lavičky navazuje na sedák', () => {
    const p = furnitureGeometry('bench', 1).getAttribute('position');
    let low = Infinity;
    // sedák je kvádr od země do 0,48 m, ostatní vrcholy patří opěradlu
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 1e-3 && Math.abs(p.getY(i) - 0.48) > 1e-3) low = Math.min(low, p.getY(i));
    expect(low).toBeLessThanOrEqual(0.48);
  });
});
