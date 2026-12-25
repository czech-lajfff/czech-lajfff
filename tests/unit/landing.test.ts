// Přistávací logika: zpevněné plochy, ILS, výběr dráhy, hodnocení dosednutí, letový model, ceny cest.
import { describe, it, expect } from 'vitest';
import { onPavement, ilsReading, pickApproach, touchdownVerdict, rolloutVerdict, zonesFromAirport, course, GLIDE_DEG } from '../../src/airport/landing';
import { liftFactor, stallSpeed, dragCoef, approachSpeed, rotateSpeed, liftRefSpeed } from '../../src/vehicles/flightModel';
import { travelPrice, AE_FARE } from '../../src/airport/travel';
import type { AirportData, RunwayRec } from '../../src/data/regionTypes';

// dráha 4 km od západu na východ: konec 09 na západě (přistání kurzem 090°), 27 na východě
const rw: RunwayRec = { ref: '09/27', w: 45, length: 4000, ends: [{ id: '09', x: 0, z: 0, course: Math.PI / 2 }, { id: '27', x: 4000, z: 0, course: (3 * Math.PI) / 2 }] };
const airport: AirportData = {
  snapshot: '2026-12-01', plane: { x0: 0, z0: 0, y0: 100, gx: 0, gz: 0 }, aerodrome: [-500, -500, 4500, -500, 4500, 500, -500, 500],
  runways: [rw], taxiways: [{ w: 23, p: [500, 100, 1500, 100] }], aprons: [{ p: [2000, 200, 2400, 200, 2400, 400, 2000, 400] }], buildings: [], stands: [],
};
const zones = zonesFromAirport(airport);

describe('zpevněné plochy', () => {
  it('dráha, pojezdová dráha a odbavovací plocha ano, tráva vedle ne', () => {
    expect(onPavement(zones, 2000, 0)).toBe(true);
    expect(onPavement(zones, 2000, 22)).toBe(true);
    expect(onPavement(zones, 2000, 60)).toBe(false);
    expect(onPavement(zones, 1000, 105)).toBe(true);
    expect(onPavement(zones, 2200, 300)).toBe(true);
    expect(onPavement(zones, 3000, 300)).toBe(false);
  });
});

describe('ILS', () => {
  it('kurz: sever 0, východ π/2', () => {
    expect(course(0, 0, 0, -10)).toBeCloseTo(0, 6);
    expect(course(0, 0, 10, 0)).toBeCloseTo(Math.PI / 2, 6);
  });
  it('na ose a sestupové rovině jsou odchylky nulové', () => {
    const d = 5000;
    const h = Math.tan((GLIDE_DEG * Math.PI) / 180) * (d + 300);
    const r = ilsReading(rw, rw.ends[0], 100, -d, 100 + h, 0);
    expect(r.dist).toBeCloseTo(d, 3);
    expect(r.lateral).toBeCloseTo(0, 3);
    expect(r.locDeg).toBeCloseTo(0, 3);
    expect(r.gsDeg).toBeCloseTo(0, 3);
    expect(r.targetHeight).toBeCloseTo(h, 3);
  });
  it('znaménka: vpravo od osy kladná boční odchylka, nad rovinou kladná sestupová', () => {
    // přistání na východ: vpravo = jih = +z
    const r = ilsReading(rw, rw.ends[0], 100, -5000, 600, 200);
    expect(r.lateral).toBeGreaterThan(0);
    expect(r.locDeg).toBeGreaterThan(0);
    expect(r.gsDeg).toBeGreaterThan(0);
  });
  it('výběr konce dráhy podle polohy a směru letu', () => {
    expect(pickApproach([rw], -6000, 300, Math.PI / 2)?.end.id).toBe('09');
    expect(pickApproach([rw], 10000, -200, (3 * Math.PI) / 2)?.end.id).toBe('27');
    expect(pickApproach([rw], -6000, 0, (3 * Math.PI) / 2)).toBeNull(); // letí pryč
    expect(pickApproach([rw], -6000, 9000, Math.PI / 2)).toBeNull(); // mimo kužel
  });
});

describe('dosednutí', () => {
  const ok = { vy: -2, roll: 0.05, pitch: 0.05, speed: 25, gearDown: true, paved: true, water: false };
  it('měkké přistání na dráze projde', () => { expect(touchdownVerdict(ok)).toBeNull(); });
  it('havárie: tvrdě, náklon, bez podvozku, mimo dráhu, voda', () => {
    expect(touchdownVerdict({ ...ok, vy: -8 })).toMatch(/Tvrdé/);
    expect(touchdownVerdict({ ...ok, roll: 0.7 })).toMatch(/Křídlo/);
    expect(touchdownVerdict({ ...ok, gearDown: false })).toMatch(/podvozku/);
    expect(touchdownVerdict({ ...ok, paved: false })).toMatch(/mimo dráhu/);
    expect(touchdownVerdict({ ...ok, paved: false, speed: 10 })).toBeNull();
    expect(touchdownVerdict({ ...ok, water: true })).toMatch(/vody/);
  });
  it('sjetí z dráhy ve vysoké rychlosti', () => {
    expect(rolloutVerdict(25, false)).toMatch(/sjelo z dráhy/);
    expect(rolloutVerdict(8, false)).toBeNull();
    expect(rolloutVerdict(25, true)).toBeNull();
  });
});

describe('letový model', () => {
  it('klapky snižují pádovou rychlost a přidávají odpor', () => {
    expect(stallSpeed(2)).toBeLessThan(stallSpeed(0));
    expect(dragCoef(2, true)).toBeGreaterThan(dragCoef(0, false));
    expect(approachSpeed(2)).toBeLessThan(approachSpeed(0));
    expect(rotateSpeed(0)).toBeLessThan(liftRefSpeed(0));
  });
  it('vztlak: 0 pod pádovou rychlostí, 1 g na referenční, max. 1,3 g, monotónní', () => {
    for (const f of [0, 1, 2]) {
      expect(liftFactor(stallSpeed(f) - 1, f)).toBe(0);
      expect(liftFactor(liftRefSpeed(f), f)).toBeCloseTo(1, 6);
      expect(liftFactor(200, f)).toBeCloseTo(1.3, 6);
      let prev = 0;
      for (let v = 0; v < 80; v += 0.5) { const l = liftFactor(v, f); expect(l).toBeGreaterThanOrEqual(prev); prev = l; }
    }
    // s plnými klapkami unese letadlo přibližovací rychlost
    expect(liftFactor(approachSpeed(2), 2)).toBeGreaterThanOrEqual(1);
  });
});

describe('cesty na letiště', () => {
  it('trolejbus s platnou jízdenkou zdarma, jinak 90min jízdenka; AE zvláštní tarif; taxi podle vzdálenosti', () => {
    expect(travelPrice('bus', { x: 0, z: 0 }, 'airport', true)).toBe(0);
    expect(travelPrice('bus', { x: 0, z: 0 }, 'airport', false)).toBeGreaterThan(0);
    expect(travelPrice('ae', { x: 0, z: 0 }, 'airport', false)).toBe(AE_FARE);
    const near = travelPrice('taxi', { x: -8000, z: 0 }, 'airport', false, { x: -11500, z: -1500 });
    const far = travelPrice('taxi', { x: 3000, z: 2000 }, 'airport', false, { x: -11500, z: -1500 });
    expect(far).toBeGreaterThan(near);
    expect(far).toBeGreaterThan(500);
  });
});
