import { describe, expect, it } from 'vitest';
import { band, frame, limits, paired, parkRoute, stats } from '../../tools/ipr-3d/kampa-park.mjs';

describe('Park na Kampě – jen pěší most 28702063', () => {
  it('měří nástupy po navazujících cestách a na uzlu drží směr mostu', () => {
    const r = parkRoute();
    expect(r.osm).toBe(28702063);
    expect(r.width).toBeCloseTo(3.1);
    expect(r.length).toBeCloseTo(18.527, 3);
    const a = frame(r, 0), b = frame(r, r.length);
    expect(a.relative(b).n).toBeCloseTo(0, 8);
    expect(b.relative(a).ds).toBeCloseTo(-r.length, 8);
    expect(frame(r, -6).relative(a).ds).toBeCloseTo(6, 8);
    expect(frame(r, r.length + 6).relative(b).n).toBeCloseTo(0, 8);
    expect(frame(r, r.length + 6).en[0]).toBeCloseTo(-743795.64, 2);
    expect(() => frame(r, r.length + 7)).toThrow(/trasu/);
  });

  it('neprodlouží hranu, nevrátí šířku k protějšímu břehu odbočky ani neodvodí kótu zdi', () => {
    const left = [{ ds: -1, n: -3, h: 190 }, { ds: 1, n: -1, h: 188 }];
    const beyond = [{ ds: -1, n: 1 }, { ds: -0.5, n: 2 }];
    const far = [{ ds: -1, n: 7 }, { ds: 1, n: 7 }];
    expect(limits([left, beyond, far])).toEqual({ left: -2, right: null, width: null });
    const right = [{ ds: 1, n: 2 }, { ds: -1, n: 2 }];
    expect(limits([left, right, far])).toEqual({ left: -2, right: 2, width: 4 });
  });

  it('oddělí od středu i stejně klasifikované body u zdi a před řezem', () => {
    const points = [[0, 1.8, 190.6], [0.51, 0, 189.4], [0, -0.5, 189.6], [0, 0.6, 189.9]]
      .map(([ds, n, h]) => ({ cls: 17, ds, n, h }));
    const inner = stats(band(points));
    expect(inner.count).toBe(2);
    expect(inner.median.h).toBe(189.6);
    expect(stats(band(points, 1.85, 0.25)).median.h).toBe(190.6);
    expect(stats(band(points, -2, 0.25))).toBeNull();
  });

  it('odloží oba body možné zlomové dvojice 1G, nikoli celý profil', () => {
    const p = { e: -743821.09, north: -1043127.48, cls: 6, h: 188.61 };
    const q = { ...p, e: p.e + 0.1, h: 189.24 };
    const cloud = [p, q, { ...q, cls: 2 }, { ...p, e: p.e + 1 }];
    expect(cloud.map(v => paired(v, cloud))).toEqual([true, true, false, false]);
  });
});
