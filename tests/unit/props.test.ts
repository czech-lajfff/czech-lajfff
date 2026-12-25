// Fyzika drobných objektů: rozmístění po dlaždicích, aktivace a uvolnění těles, pojistka polohy.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { JOBS } from '../../src/activities/jobs/shift';
import { placeProps, osmFurniture, activationChanges, settleY, PROP_SPECS } from '../../src/physics/propLogic';
import type { RoadRec, AreaRec, PoiRec } from '../../src/data/types';
import { inCastleGrounds } from '../../src/world/castle/castlePlan';

const rect = { minX: 1000, minZ: 1000, maxX: 1500, maxZ: 1500 };
const roads: RoadRec[] = [
  { id: 1, p: new Float32Array([1000, 1250, 1500, 1250]), w: 10, t: 'residential' },
  { id: 2, p: new Float32Array([1250, 1000, 1250, 1500]), w: 12, t: 'secondary' },
  { id: 3, p: new Float32Array([1100, 1100, 1400, 1100]), w: 10, t: 'residential', bridge: 1 },
];
const areas: AreaRec[] = [{ id: 4, k: 'square', p: new Float32Array([1300, 1300, 1450, 1300, 1450, 1450, 1300, 1450]) }];
const pois: PoiRec[] = Array.from({ length: 40 }, (_, i) => ({ id: 10 + i, x: 1020 + i * 10, z: 1400, k: 'shop' }));

describe('rozmístění objektů', () => {
  const a = placeProps(2, 2, rect, roads, pois, areas);
  it('je deterministické a v obdélníku dlaždice', () => {
    expect(placeProps(2, 2, rect, roads, pois, areas)).toEqual(a);
    expect(a.length).toBeGreaterThan(5);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(rect.minX);
      expect(p.x).toBeLessThan(rect.maxX);
      expect(p.z).toBeGreaterThanOrEqual(rect.minZ);
      expect(p.z).toBeLessThan(rect.maxZ);
    }
  });
  it('objekty se nepřekrývají a na mostě nejsou', () => {
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      const d = Math.hypot(a[i].x - a[j].x, a[i].z - a[j].z);
      expect(d).toBeGreaterThanOrEqual(PROP_SPECS[a[i].kind].radius + PROP_SPECS[a[j].kind].radius - 1e-6);
    }
    expect(a.some((p) => Math.abs(p.z - 1100) < 8 && p.x > 1110 && p.x < 1390 && p.kind === 'bin')).toBe(false);
  });
  it('popelnice stojí u chodníku (mimo vozovku), lavičky/stánky na náměstí', () => {
    const bins = a.filter((p) => p.kind === 'bin');
    expect(bins.length).toBeGreaterThan(0);
    for (const p of bins) {
      const dRoad = Math.min(Math.abs(p.z - 1250) - 5, Math.abs(p.x - 1250) - 6);
      expect(dRoad).toBeGreaterThan(0.5);
    }
    expect(a.some((p) => (p.kind === 'bench' || p.kind === 'stall') && p.x > 1300 && p.z > 1300)).toBe(true);
  });
  it('vánoční trh na Staroměstském náměstí zůstává bez objektů', () => {
    const r = placeProps(0, 0, { minX: -250, minZ: -250, maxX: 250, maxZ: 250 }, [{ id: 1, p: new Float32Array([-250, 10, 250, 10]), w: 10, t: 'residential' }], [], []);
    expect(r.every((p) => Math.hypot(p.x, p.z) > 160)).toBe(true);
  });
  it('v areálu Pražského hradu nejsou stánky ani zboží u podniků, jinde zůstávají', () => {
    const trade = (x: number, z: number) => {
      const sq: AreaRec = { id: 4, k: 'square', p: new Float32Array([x - 30, z - 30, x + 30, z - 30, x + 30, z + 30, x - 30, z + 30]) };
      const shops: PoiRec[] = Array.from({ length: 12 }, (_, i) => ({ id: 30 + i, x: x - 25 + i * 4, z, k: 'shop' }));
      let n = 0;
      for (let t = 0; t < 12; t++) n += placeProps(t, 5, { minX: x - 100, minZ: z - 100, maxX: x + 100, maxZ: z + 100 }, [], shops, [sq]).filter((p) => ['stall', 'crate', 'parcel', 'cart'].includes(p.kind)).length;
      return n;
    };
    expect(trade(-1481, -362)).toBe(0); // II. nádvoří
    for (const [x, z] of [[-1475, -284], [-1640, -225]]) expect(inCastleGrounds(x, z)).toBe(true); // jih III. a I. nádvoří
    for (const [x, z] of [[-1398, -130], [-1148, -328]]) expect(inCastleGrounds(x, z)).toBe(false); // Malá Strana
    expect(trade(1300, 1300)).toBeGreaterThan(5);
  });
});

describe('stánky jen na skutečných trzích', () => {
  const tile = (tx: number, tz: number) => {
    const d = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
    return placeProps(tx, tz, { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 }, d.roads, d.pois, d.areas, 140, osmFurniture(d.furn));
  };
  const stalls = (tx: number, tz: number) => tile(tx, tz).filter((p) => p.kind === 'stall');
  it('II. nádvoří Hradu, Pohořelec, Anděl ani Václavské náměstí je nemají', () => {
    for (const [tx, tz] of [[-4, -1], [-3, -1], [-5, -1], [-5, 0], [-3, 3], [1, 1]]) expect(stalls(tx, tz), `${tx}, ${tz}`).toEqual([]);
  });
  it('farmářské trhy na náměstí Jiřího z Poděbrad a Havelské tržiště je mají', () => {
    const jirak = stalls(4, 2);
    expect(jirak.length).toBeGreaterThan(0);
    for (const p of jirak) { expect(p.x).toBeGreaterThan(1997); expect(p.x).toBeLessThan(2077); expect(p.z).toBeGreaterThan(1006); expect(p.z).toBeLessThan(1137); }
    const row = [...stalls(-1, 0), ...stalls(0, 0)], [cx, cz] = JOBS.stall.route[0];
    expect(row.length).toBeGreaterThanOrEqual(8);
    for (const p of row) {
      expect(Math.hypot(p.x + 15, p.z - 297)).toBeLessThan(40);
      expect(Math.hypot(p.x - cx, p.z - cz)).toBeGreaterThan(2.4); // místo pro brigádníka
    }
  });
  it('ostatní předměty zůstanou na místě, ať na náměstí trh je, nebo ne', () => {
    let seen = 0;
    for (let k = 0; k < 40; k++) {
      const make = (id: number) => placeProps(2 + k * 7, 2, rect, roads, pois, [{ ...areas[0], id }]);
      const market = make(21185553), plain = make(4);
      expect(plain).toEqual(market.filter((p) => p.kind !== 'stall'));
      seen += market.length - plain.length;
    }
    expect(seen).toBeGreaterThan(10);
  });
});

describe('aktivace těles', () => {
  it('hystereze: aktivace do 40 m, uvolnění až za 70 m', () => {
    const props = [
      { x: 10, z: 0, active: false }, { x: 50, z: 0, active: false }, { x: 50, z: 0, active: true }, { x: 80, z: 0, active: true },
    ];
    const r = activationChanges(props, 0, 0);
    expect(r.activate).toEqual([0]);
    expect(r.release).toEqual([3]);
  });
  it('pojistka: objekt pod terénem nebo vysoko ve vzduchu se vrátí na zem', () => {
    expect(settleY(-5, 10, 0.5)).toBe(10.5);
    expect(settleY(100, 10, 0.5)).toBe(10.5);
    expect(settleY(10.6, 10, 0.5)).toBe(10.6);
  });
});

describe('volné předměty', () => {
  it('míč vzniká v parku i vedle laviček z OSM', () => {
    const park: AreaRec = { ...areas[0], k: 'park' };
    const placed = placeProps(2, 2, rect, [], [], [park], 140, { bench: true, bin: true });
    expect(placed.map(p => p.kind)).toEqual(['ball']);
    expect(PROP_SPECS.ball.shape).toBe('sphere');
  });

  it('těleso uvolněné po 30 sekundách klidu se další snímek samo neobnoví', () => {
    const q = { x: 1, z: 0, active: false, idle: 30 };
    expect(activationChanges([q], 0, 0).activate).toEqual([]);
    expect(activationChanges([{ ...q, idle: 0 }], 0, 0).activate).toEqual([0]);
  });
});
