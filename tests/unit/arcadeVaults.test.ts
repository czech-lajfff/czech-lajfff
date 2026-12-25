import { describe, expect, it } from 'vitest';
import type { ArcadeSpan } from '../../src/world/arcades';
import { ARCADE_H, ARCADE_T } from '../../src/world/arcades';
import type { BuildingInfo } from '../../src/world/Buildings';
import { postWidth, ultraVaults } from '../../src/world/ultra/arcadeVaults';

const ring = [0, 0, 20, 0, 20, 14, 0, 14];
const house = (arcades: ArcadeSpan[], p = ring): BuildingInfo => ({ rec: { id: 1, p, h: 14, roof: 'gabled' }, base: 100, top: 114, arcades }) as unknown as BuildingInfo;
const span: ArcadeSpan = { edge: 0, t0: 0, t1: 20, depth: 3 };

describe('klenby podloubí v Ultra', () => {
  it('klenou se pod stropem, nad hlavou a trojúhelníky míří ke svým normálám', () => {
    for (const p of [ring, [0, 14, 20, 14, 20, 0, 0, 0]]) {
      const { geo } = ultraVaults([house([span], p)])!, P = geo.attributes.position, N = geo.attributes.normal, I = geo.index!;
      let low = Infinity, top = 0;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i) - 100, z = p === ring ? P.getZ(i) : 14 - P.getZ(i);
        expect(Math.hypot(N.getX(i), N.getY(i), N.getZ(i))).toBeCloseTo(1, 3);
        expect(y).toBeLessThan(ARCADE_H + 1e-4);
        if (x < 0.6 || x > 19.4) continue; // nárožní pilíře
        expect(y).toBeGreaterThan(2.4);
        expect(z).toBeGreaterThan(ARCADE_T - 1e-6); expect(z).toBeLessThan(3 + 1e-6);
        low = Math.min(low, y); top = Math.max(top, y);
      }
      expect(top).toBeCloseTo(ARCADE_H - 0.03, 1);
      expect(low).toBeLessThan(3.1);
      for (let i = 0; i < I.count; i += 3) {
        const [a, c, d] = [I.getX(i), I.getX(i + 1), I.getX(i + 2)], s = (k: number) => [P.getX(k) - P.getX(a), P.getY(k) - P.getY(a), P.getZ(k) - P.getZ(a)];
        const u = s(c), w = s(d), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        expect(n[0] * N.getX(a) + n[1] * N.getY(a) + n[2] * N.getZ(a)).toBeGreaterThan(0);
      }
    }
  });

  it('konce chodby mají čelo od oblouku až ke stropu, otočené ven', () => {
    const { geo } = ultraVaults([house([{ ...span, t0: 4, t1: 16 }])])!, P = geo.attributes.position, N = geo.attributes.normal, I = geo.index!;
    for (const [x, nx] of [[4, -1], [16, 1]]) {
      let area = 0, top = 0;
      for (let i = 0; i < I.count; i += 3) {
        const v = [0, 1, 2].map((k) => I.getX(i + k));
        if (!v.every((k) => Math.abs(P.getX(k) - x) < 1e-4 && N.getX(k) * nx > 0.99)) continue;
        const [a, b, c] = v.map((k) => [P.getZ(k), P.getY(k)]);
        area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; top = Math.max(top, a[1], b[1], c[1]);
      }
      expect(top).toBeCloseTo(100 + ARCADE_H, 3);
      expect(area).toBeGreaterThan(0.3); expect(area).toBeLessThan((3 - ARCADE_T) * 0.63);
    }
  });

  it('lucerny visí v chodbě mimo značky dveří 0,9 m od fasády, ob jedno pole', () => {
    const { lights } = ultraVaults([house([span])])!;
    expect(lights.length).toBeGreaterThan(1);
    for (const l of lights) { expect(l.z - 0.9).toBeGreaterThan(0.17 + 0.22 + 0.1); expect(3 - l.z).toBeGreaterThan(0.4); expect(l.y).toBe(100); }
  });

  it('nehistorický dům má rovný strop po celé chodbě a stejné lucerny, bez klenby a pilířů', () => {
    const old = house([span]), plain = { ...old, rec: { ...old.rec, roof: 'flat', t: 'office' } } as unknown as BuildingInfo;
    const { geo, lights } = ultraVaults([plain])!, P = geo.attributes.position, N = geo.attributes.normal, I = geo.index!;
    expect(lights).toEqual(ultraVaults([old])!.lights);
    let area = 0;
    for (let i = 0; i < I.count; i += 3) {
      const v = [0, 1, 2].map((k) => I.getX(i + k));
      if (!v.every((k) => Math.abs(P.getY(k) - 100 - (ARCADE_H - 0.03)) < 1e-4 && N.getY(k) < -0.99)) continue;
      const [a, b, c] = v.map((k) => [P.getX(k), P.getZ(k)]);
      expect((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])).toBeLessThan(0); // líc dolů
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    }
    expect(area).toBeCloseTo(20 * (3 - ARCADE_T), 2);
    // mimo lucerny není pod stropem nic
    for (let i = 0; i < P.count; i++) if (P.getY(i) - 100 < ARCADE_H - 0.04) expect(Math.min(...lights.map((l) => Math.hypot(P.getX(i) - l.x, P.getZ(i) - l.z)))).toBeLessThan(0.2);
  });

  it('rovný strop čte světlo lamp podél chodby a dva stropy v rohu neleží ve stejné rovině', () => {
    const b = house([span, { edge: 1, t0: 0, t1: 14, depth: 3 }]), { geo } = ultraVaults([{ ...b, rec: { ...b.rec, roof: 'flat', t: 'office' } } as unknown as BuildingInfo])!, P = geo.attributes.position, N = geo.attributes.normal;
    const levels = new Map<string, Set<string>>();
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i) - 100, l = Math.hypot(N.getX(i), N.getZ(i));
      if (y < ARCADE_H - 0.04 || N.getY(i) > -0.99) continue;
      expect(l).toBeGreaterThan(0.03);
      const key = y.toFixed(3); levels.set(key, (levels.get(key) ?? new Set()).add(`${Math.abs(N.getX(i) / l).toFixed(2)} ${Math.abs(N.getZ(i) / l).toFixed(2)}`));
    }
    expect([...levels.values()].map((s) => [...s])).toEqual([['1.00 0.00'], ['0.00 1.00']]);
  });

  it('dům bez podloubí ani průjezdu nedostane nic', () => { expect(ultraVaults([house([])])).toBeNull(); });

  it('nárožní pilíř zakryje celé okno u rohu a nezasáhne do dveří', () => {
    // 5 os po 3 m, dveře na prostřední: okno s osou 0,2 m za rohem se zakryje celé, dál od rohu stačí půl metru
    expect(postWidth(15, 4.3, 1, 10)).toBeCloseTo(0.88);
    expect(postWidth(15, 3, 1, 10)).toBeCloseTo(0.5);
    expect(postWidth(15, 7.4, 1, 7)).toBe(0); // roh uvnitř dveří
    expect(postWidth(15, 6.2, 1, 8)).toBeCloseTo(0.4);
    expect(postWidth(15, 4.7, -1, 4.7)).toBeCloseTo(0.88);
  });
});
