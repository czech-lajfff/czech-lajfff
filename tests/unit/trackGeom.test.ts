// Geometrie tras MHD (#83): posun osy trasy doprava ve směru jízdy, poloha a délka soupravy pro provoz aut a chodce.
import { describe, it, expect } from 'vitest';
import { Polyline } from '../../src/core/util';
import { consistPose, offsetPolyline, rightOf } from '../../src/transit/trackGeom';
import { TRAM_TYPES } from '../../src/transit/models';

describe('offsetPolyline: pravostranný provoz', () => {
  // x = východ, z = jih: jízda na sever má vpravo východ (+x), jízda na východ jih (+z)
  it('jízda na sever → kolej na východ od osy', () => {
    const p = offsetPolyline([0, 0, 0, -100], 1.4);
    expect(p[0]).toBeCloseTo(1.4);
    expect(p[1]).toBeCloseTo(0);
    expect(p[2]).toBeCloseTo(1.4);
    expect(p[3]).toBeCloseTo(-100);
  });
  it('jízda na východ → kolej na jih od osy (+z)', () => {
    const p = offsetPolyline([0, 0, 50, 0, 100, 0], 1.8);
    for (let i = 0; i < 3; i++) { expect(p[i * 2 + 1]).toBeCloseTo(1.8); expect(p[i * 2]).toBeCloseTo(i * 50); }
  });
  it('opačné směry stejné osy jedou po různých kolejích (vzdálenost 2 × posun)', () => {
    const a = offsetPolyline([0, 0, 0, 100], 1.4), b = offsetPolyline([0, 100, 0, 0], 1.4);
    expect(Math.abs(a[0] - b[2])).toBeCloseTo(2.8);
  });
  it('posun je na pravé straně vozu natočeného podle směru jízdy (strana dveří)', () => {
    const shape = [0, 0, 30, -40, 80, -60];
    const track = new Polyline(offsetPolyline(shape, 1.4)), axis = new Polyline(shape);
    for (const s of [5, 30, 60]) {
      const [x, z, h] = axis.sample(s);
      const [rx, rz] = rightOf(h);
      const q = track.project(x, z);
      const [tx, tz] = track.sample(q.s);
      // bod koleje leží vpravo od osy (kladný průmět na pravý vektor), asi 1,4 m
      expect((tx - x) * rx + (tz - z) * rz).toBeGreaterThan(1.2);
      expect(q.d).toBeCloseTo(1.4, 0);
    }
  });
  it('nulový posun nic nemění, záporný posouvá doleva', () => {
    expect(offsetPolyline([0, 0, 0, -10], 0)).toEqual([0, 0, 0, -10]);
    expect(offsetPolyline([0, 0, 0, -10], -2)[0]).toBeCloseTo(-2);
  });
});

describe('consistPose: souprava pro provoz aut a chodce', () => {
  const track = new Polyline([0, 0, 0, 200]); // na jih, h = 0
  it('dvojice krátkých tramvají: střed soupravy a celková délka, čelo ve car.s', () => {
    const tt = TRAM_TYPES.short;
    const front = 100;
    const p = consistPose(track, front, tt.length);
    expect(p.h).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(front - tt.length / 2);
    // obdélník ± length / 2 od středu: čelo přesně v car.s, konec za druhým vozem
    expect(p.z + tt.length / 2).toBeCloseTo(front);
    expect(p.z - tt.length / 2).toBeCloseTo(front - (2 * tt.carLength + tt.gap));
    // původní chyba: délka soupravy kolem středu prvního vozu přesahovala čelo o (length − carLength) / 2 ≈ 7 m
    const firstMid = front - tt.carLength / 2;
    expect(firstMid + tt.length / 2 - front).toBeGreaterThan(7);
  });
  it('jeden vůz (článková tramvaj, autobus): střed soupravy = střed vozu', () => {
    const tt = TRAM_TYPES.articulated;
    const p = consistPose(track, 80, tt.length);
    expect(p.z).toBeCloseTo(80 - tt.carLength / 2);
  });
  it('směr tětivy čelo–konec v oblouku a na začátku koleje', () => {
    const bend = new Polyline([0, 0, 0, 50, 50, 50]);
    const p = consistPose(bend, 60, 20); // čelo 10 m za zatáčkou na východ, konec 10 m před ní
    expect(p.h).toBeCloseTo(Math.PI / 4);
    const q = consistPose(track, 5, 30); // souprava teprve vjíždí (konec mimo kolej)
    expect(q.z).toBeCloseTo(0);
    expect(q.h).toBeCloseTo(0);
  });
});
