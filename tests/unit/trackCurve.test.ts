import { describe, expect, it } from 'vitest';
import type { RailRec } from '../../src/data/types';
import { curveTrack, curveTracks, TRACK_SAGITTA } from '../../src/roads/trackCurve';

const rail = (id: number, p: number[], extra: Partial<RailRec> = {}): RailRec => ({ id, t: 'tram', p: Float32Array.from(p), ...extra });
/** body kružnice kolem počátku po `deg` stupních */
const arc = (r: number, deg: number, n: number): number[] => Array.from({ length: n }, (_, i) => i * deg * Math.PI / 180).flatMap((a) => [Math.cos(a) * r, Math.sin(a) * r]);
const dirs = (p: ArrayLike<number>): number[] => { const o: number[] = []; for (let i = 2; i < p.length; i += 2) o.push(Math.atan2(p[i + 1] - p[i - 1], p[i] - p[i - 2])); return o; };
const bends = (p: ArrayLike<number>): number[] => { const d = dirs(p); return d.slice(1).map((v, i) => { const t = Math.abs(v - d[i]); return Math.min(t, 2 * Math.PI - t) * 180 / Math.PI; }); };
const toLine = (q: number[], x: number, z: number): number => {
  let best = Infinity;
  for (let i = 2; i < q.length; i += 2) {
    const dx = q[i] - q[i - 2], dz = q[i + 1] - q[i - 1], t = Math.max(0, Math.min(1, ((x - q[i - 2]) * dx + (z - q[i - 1]) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - q[i - 2] - dx * t, z - q[i - 1] - dz * t));
  }
  return best;
};

describe('plynulé osy tramvajových kolejí', () => {
  it('oblouk prochází body OSM, drží poloměr a nemá ostré zlomy', () => {
    const p = arc(20, 14, 10), c = curveTrack(p);
    for (let i = 0; i < p.length; i += 2) expect(Math.min(...Array.from({ length: c.length / 2 }, (_, k) => Math.hypot(c[k * 2] - p[i], c[k * 2 + 1] - p[i + 1])))).toBeLessThan(1e-9);
    for (let i = 4; i < c.length - 4; i += 2) if (toLine(p.slice(2, -2), c[i], c[i + 1]) < 0.2) expect(Math.abs(Math.hypot(c[i], c[i + 1]) - 20)).toBeLessThan(0.12);
    expect(Math.max(...bends(p))).toBeGreaterThan(13);
    expect(Math.max(...bends(c))).toBeLessThan(8);
  });

  it('tětiva dílku se od oblouku smyčky odchýlí nejvýš o centimetr', () => {
    for (const r of [18, 25, 60]) {
      const fine = curveTrack(arc(r, 14, 10)), c = curveTracks([rail(1, arc(r, 14, 10))])[0].p, b = bends(c).map((d) => d * Math.PI / 180);
      for (let i = 2; i < b.length - 2; i++) expect(Math.hypot(c[i * 2 + 2] - c[i * 2], c[i * 2 + 3] - c[i * 2 + 1]) * b[i] / 8).toBeLessThan(0.011);
      // zjednodušená osa leží u jemné křivky a má jen nutné body
      for (let i = 0; i < fine.length; i += 2) expect(toLine(Array.from(c), fine[i], fine[i + 1])).toBeLessThan(0.0086);
      expect(c.length).toBeLessThan(fine.length);
    }
  });

  it('rovinka zůstane rovinkou a před obloukem se neprohne', () => {
    expect(curveTrack([0, 0, 50, 0, 120, 0])).toEqual([0, 0, 50, 0, 120, 0]);
    const c = curveTrack([0, 0, 80, 0, 83, 0.6, 86, 1.9]);
    for (let i = 0; i < c.length; i += 2) if (c[i] < 74) expect(Math.abs(c[i + 1])).toBeLessThan(1e-9);
  });

  it('od lomené čáry se neodchýlí víc, než je dovoleno, a ostrý roh nezaoblí', () => {
    const p = [0, 0, 15, 0, 28, 8, 34, 22, 34, 40], c = curveTrack(p);
    for (let i = 0; i < c.length; i += 2) expect(toLine(p, c[i], c[i + 1])).toBeLessThanOrEqual(TRACK_SAGITTA + 1e-9);
    expect(curveTrack([0, 0, 20, 0, 20, 20])).toEqual([0, 0, 20, 0, 20, 20]);
  });

  it('odbočka vychází z hlavní koleje v jejím směru, z obou stran', () => {
    const main = rail(1, [-40, 0, 0, 0, 40, 0]);
    for (const p of [[0, 0, 5, 0.6, 10, 2.4, 14, 5]]) {
      const back = p.slice().reverse().flatMap((_, i, a) => i % 2 ? [] : [a[i + 1], a[i]]);
      const a = curveTracks([main, rail(2, p)])[1].p, b = curveTracks([main, rail(2, back)])[1].p, n = b.length;
      expect(Math.abs(dirs(a)[0])).toBeLessThan(0.05); // bez navázání by začínala pod úhlem 0,12
      expect(b[n - 2]).toBeCloseTo(0); expect(b[n - 1]).toBeCloseTo(0);
      expect(Math.abs(Math.sin(dirs(b).at(-1)!))).toBeLessThan(0.05);
    }
  });

  it('dvě části jedné koleje na sebe navazují bez zlomu', () => {
    const p = arc(25, 10, 9), [a, b] = curveTracks([rail(1, p.slice(0, 10)), rail(2, p.slice(8))]);
    const whole = [...Array.from(a.p), ...Array.from(b.p).slice(2)], join = a.p.length / 2 - 2;
    expect(bends(p)[3]).toBeCloseTo(10);
    expect(bends(whole)[join]).toBeLessThan(5.5); // běžný krok křivky je 5°
    expect(Math.max(...bends(whole))).toBeLessThan(7);
  });

  it('mosty, tunely, vlaky a okolí Štefánikova mostu nemění a podruhé už neuhlazuje', () => {
    const p = arc(20, 14, 6), keep = [rail(1, p, { bridge: 1 }), rail(2, p, { tunnel: 1 }), rail(3, p, { t: 'rail' }), rail(4, p.map((v, i) => v + (i % 2 ? -880 : 400)))];
    curveTracks(keep).forEach((r, i) => expect(r).toBe(keep[i]));
    const once = curveTracks([rail(5, p)]);
    expect(once[0].p.length).toBeGreaterThan(p.length);
    expect(curveTracks(once)[0]).toBe(once[0]);
  });
});
