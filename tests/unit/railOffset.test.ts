// Vlak na koleji po úsecích (#116): výběr koleje z OSM podél osy GTFS, plynulý přechod mezi jednokolejkou
// a dvoukolejkou a kolej ve hře z lomené čáry posunu.
import { describe, it, expect } from 'vitest';
import { Polyline } from '../../src/core/util';
import { RAIL_MAX_SLOPE, followRail, railCandidates, railOffsetAt, railOffsetKnots, smoothRailOffsets } from '../../src/transit/railOffset.mjs';
import { railTrack } from '../../src/transit/trackGeom';

// osa GTFS na východ (x roste), vpravo je jih (+z)
const EAST = [0, 0, 1000, 0];
/** kolej rovnoběžná s osou na východ ve vzdálenosti z (kladné = vpravo) od x0 do x1, úseky po 50 m */
const rail = (z: number, x0 = -50, x1 = 1050) => { const s: number[][] = []; for (let x = x0; x < x1; x += 50) s.push([x, z, x + 50, z]); return s; };

describe('railCandidates: příčné posuny rovnoběžných kolejí', () => {
  it('kolej vpravo kladná, vlevo záporná, kolmá a vzdálená se nepočítá', () => {
    const segs = [[0, 2, 100, 2], [0, -2.1, 100, -2.1], [50, -50, 50, 50], [0, 9, 100, 9]];
    expect(railCandidates(50, 0, 1, 0, segs).sort((a, b) => a - b).map((v) => +v.toFixed(2))).toEqual([-2.1, 2]);
  });
  it('úsek za bodem (podélně daleko) se nepočítá, změří ho sousední', () => {
    expect(railCandidates(50, 0, 1, 0, [[60, 0, 100, 0]])).toEqual([]);
  });
});

describe('followRail: sledování jedné koleje', () => {
  it('dvoukolejka (±2 m) → pravá kolej, jednokolejka → kolej na ose', () => {
    expect(followRail([[-2, 2], [2, -2], [-2, 2]])).toEqual([2, 2, 2]);
    expect(followRail([[0], [0.2], [-0.1]])).toEqual([0, 0.2, -0.1]);
  });
  it('v kolejišti zůstane na jedné koleji, šum osy nepřeskakuje mezi kolejemi', () => {
    // koleje vlevo -1 a vpravo +3 (osa GTFS vedle), jednotlivé vzorky trochu zašuměné
    const c = [[-1, 3], [-1.1, 2.9], [-0.9, 3.1], [-1, 3], [-1, 3]];
    const out = followRail(c);
    expect(new Set(out.map((v) => Math.sign(v!))).size).toBe(1);
  });
  it('vzorek bez koleje = mezera (null)', () => {
    expect(followRail([[2], [], [2]])).toEqual([2, null, 2]);
  });
});

describe('smoothRailOffsets: plynulý přechod', () => {
  it('skok 2 → 0 se rozloží s nejvýš povoleným sklonem, krajní hodnoty zůstanou', () => {
    const raw = [...Array(30).fill(2), ...Array(30).fill(0)];
    const k = smoothRailOffsets(raw, 590);
    expect(railOffsetAt(k, 0)).toBe(2);
    expect(railOffsetAt(k, 590)).toBe(0);
    for (let s = 0; s < 590; s += 5) expect(Math.abs(railOffsetAt(k, s + 5) - railOffsetAt(k, s))).toBeLessThanOrEqual(RAIL_MAX_SLOPE * 5 + 0.05);
  });
  it('mezery se doplní z okolí, bez koleje celá trasa výchozí posun', () => {
    expect(smoothRailOffsets([null, null], 10)).toEqual([0, 2, 10, 2]);
    const k = smoothRailOffsets([0, 0, null, null, 0, 0], 50);
    for (let s = 0; s <= 50; s += 10) expect(railOffsetAt(k, s)).toBe(0);
  });
  it('jednotlivý vychýlený vzorek (výhybka) medián odstraní', () => {
    const k = smoothRailOffsets([2, 2, 2, -4, 2, 2, 2], 60);
    expect(k).toEqual([0, 2, 60, 2]);
  });
});

describe('railOffsetKnots + railTrack: vlak na koleji', () => {
  // první polovina dvoukolejka (koleje ±2 m od osy), druhá jednokolejka na ose
  const segs = [...rail(2, -50, 500), ...rail(-2, -50, 500), ...rail(0, 500, 1050)];
  const knots = railOffsetKnots(EAST, () => segs);
  it('dvoukolejka +2 m, jednokolejka 0, přechod plynulý', () => {
    expect(railOffsetAt(knots, 200)).toBeCloseTo(2, 1);
    expect(railOffsetAt(knots, 800)).toBeCloseTo(0, 1);
    for (let s = 0; s < 1000; s += 5) expect(Math.abs(railOffsetAt(knots, s + 5) - railOffsetAt(knots, s))).toBeLessThanOrEqual(RAIL_MAX_SLOPE * 5 + 0.05);
  });
  it('kolej ve hře leží na kolejích z OSM a vložené zlomy jsou na místě', () => {
    const track = new Polyline(railTrack(EAST, knots));
    for (const x of [100, 300, 700, 950]) {
      const [, z] = track.sample(track.project(x, 0).s);
      expect(Math.abs(z - (x < 500 ? 2 : 0))).toBeLessThan(0.15);
    }
    expect(track.length).toBeGreaterThan(999);
  });
  it('bez zlomů uvnitř dlouhého úseku by přechod nebyl na místě: railTrack je vkládá', () => {
    expect(railTrack(EAST, [0, 2, 1000, 2]).length).toBe(4);
    expect(railTrack(EAST, [0, 2, 400, 2, 500, 0, 1000, 0]).length).toBe(8);
  });
  it('trasa bez kolejí v okolí: výchozí posun 2 m (#101)', () => {
    expect(railOffsetKnots(EAST, () => [])).toEqual([0, 2, 1000, 2]);
  });
});
