import { describe, expect, it } from 'vitest';
import type { RoadRec } from '../../src/data/types';
import type { BuildingInfo } from '../../src/world/Buildings';
import { fitKnownBuildings } from '../../src/world/knownBuildings';
import { passagePlanner } from '../../src/world/passagePlan';
import { PASSAGE_H } from '../../src/world/passageShape';
import { passageVaults, planVault, vaultArc } from '../../src/world/ultra/passageVaults';

const street = (p: number[], w = 3): RoadRec => ({ id: 28115121, p: Float32Array.from(p), w, t: 'footway', bp: 1 });
const box = [0, 0, 20, 0, 20, 14, 0, 14];
const plan = (roads: RoadRec[], ring = box, h = (x: number) => x / 10) => passagePlanner(roads, h)([ring])!;
const house = (p: number[], passage = plan([street([-3, 6, 23, 6])], p)): BuildingInfo =>
  ({ rec: { id: 1, p, h: 14, roof: 'gabled' }, base: 0, top: 14, passage }) as unknown as BuildingInfo;

describe('klenby průjezdů v Ultra', () => {
  it('přímý průjezd má řezy po celé délce a dva vjezdy otočené ven', () => {
    const p = plan([street([-3, 6, 23, 6])]), v = planVault(p.floors[0], p.walls)!;
    expect(v.rows.length).toBeGreaterThan(8);
    for (const r of v.rows) expect(Math.hypot(r.r[0] - r.l[0], r.r[1] - r.l[1])).toBeCloseTo(3, 3);
    expect(v.ends.map((e) => Math.round(e.out[0])).sort()).toEqual([-1, 1]);
    expect(v.ends.every((e) => e.wall)).toBe(true);
  });

  it('zalomený průjezd se zaklene celý, křižovatka zůstane rovná', () => {
    const bent = plan([street([-3, 6, 9, 6, 11, 9, 23, 9])]);
    expect(planVault(bent.floors[0], bent.walls)).not.toBeNull();
    const cross = plan([street([-3, 6, 9, 6, 11, 9, 23, 9]), street([11, 9, 11, 17])]);
    expect(planVault(cross.floors[0], cross.walls)).toBeNull();
  });

  it('mezi navazujícími průjezdy dvou domů portál není', () => {
    const p = plan([street([-3, 6, 23, 6])]);
    expect(planVault(p.floors[0], p.walls, (x) => x > 20)!.ends.map((e) => e.wall).sort()).toEqual([false, true]);
  });

  it('síť leží pod stropem, nezužuje průchod u země a trojúhelníky míří ke svým normálám', () => {
    for (const id of [1, 179183368, 315625887]) {
    const b = house(box); b.rec.id = id;
    const g = passageVaults([b])!, P = g.attributes.position, N = g.attributes.normal, I = g.index!;
    expect(P.count).toBeGreaterThan(200);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      expect(Number.isFinite(x + y + z + N.getX(i) + N.getY(i) + N.getZ(i))).toBe(true);
      expect(Math.hypot(N.getX(i), N.getY(i), N.getZ(i))).toBeCloseTo(1, 3);
      if (x < 0.01 || x > 19.99) continue;
      expect(y).toBeLessThan(x / 10 + PASSAGE_H - 0.2);
      // v průchozím profilu (postava 0,35 m od stěny) nic do 2,4 m nad zemí
      if (Math.abs(z - 6) < 1.1) expect(y - x / 10).toBeGreaterThan(2.4);
    }
    for (let i = 0; i < I.count; i += 3) {
      const [a, c, d] = [I.getX(i), I.getX(i + 1), I.getX(i + 2)], s = (k: number, q: number) => [P.getX(k) - P.getX(q), P.getY(k) - P.getY(q), P.getZ(k) - P.getZ(q)];
      const u = s(c, a), w = s(d, a), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      expect(n[0] * N.getX(a) + n[1] * N.getY(a) + n[2] * N.getZ(a)).toBeGreaterThan(0);
    }
    }
  });

  it('omítnutá brána leží v rovině domu, ve vrcholu klenby není normála svislá', () => {
    const b = house(box); b.rec.id = 179183368;
    const { position: P, normal: N } = passageVaults([b])!.attributes;
    let out = 0, flat = 1;
    for (let i = 0; i < P.count; i++) {
      out = Math.max(out, -P.getX(i), P.getX(i) - 20);
      if (P.getX(i) > 1 && P.getX(i) < 19 && P.getY(i) - P.getX(i) / 10 > 3.2 && N.getY(i) < -0.99 && Math.abs(P.getZ(i) - 6) < 0.01) flat = Math.min(flat, Math.hypot(N.getX(i), N.getZ(i)));
    }
    expect(out).toBeLessThan(0.1);
    expect(flat).toBeGreaterThan(0.03);
  });

  it('západní brána Ungeltu má výšku skutečného domu, ostatní domy se nemění', () => {
    const p = new Float32Array(), list = [{ id: 315625887, h: 6.3, t: 'yes', p }, { id: 5, h: 6.3, t: 'yes', p }];
    fitKnownBuildings(list);
    expect(list[0]).toMatchObject({ h: 12.6, roof: 'gabled' });
    expect(list[1]).toEqual({ id: 5, h: 6.3, t: 'yes', p });
  });

  it('průčelí nad západní bránou má v obou patrech okna do ulice, pod okapem a na šířku domu', () => {
    const ring = [0, 4.3, 20, 4.3, 20, 7.7, 0, 7.7], flat = (id: number, h = 12.6) => {
      const b = house(ring, plan([street([-3, 6, 23, 6], 2.5)], ring, () => 0)); Object.assign(b.rec, { id, h }); return passageVaults([{ ...b, top: h }])!;
    };
    const g = flat(315625887), P = g.attributes.position, S = g.attributes.aGab, glass: number[] = [];
    for (let i = 0; i < P.count; i++) {
      if (P.getY(i) > PASSAGE_H + 1) { expect(P.getX(i)).toBeLessThan(0); expect(Math.abs(P.getZ(i) - 6)).toBeLessThan(1.7); expect(P.getY(i)).toBeLessThan(12.6 - 1.25); }
      if (S.getZ(i) === -4) glass.push(P.getY(i));
    }
    expect(glass.length).toBe(2 * 3 * 4 * 4);
    expect(glass.filter((y) => y < 7).length).toBe(48);
    // na nízkém domě (původní výška z OSM) by okna neměla kam přijít
    expect(Math.max(...Array.from(flat(315625887, 6.3).attributes.position.array).filter((_, i) => i % 3 === 1))).toBeLessThan(PASSAGE_H + 1);
  });

  it('oblouk začíná i končí svisle a dům bez průjezdu nic nestojí', () => {
    const a = vaultArc(3);
    expect(a[0]).toMatchObject({ f: 0, nx: 1 });
    expect(a[a.length - 1].nx).toBeCloseTo(-1);
    expect(Math.min(...a.map((p) => p.drop))).toBeCloseTo(0);
    expect(passageVaults([{ ...house(box), passage: undefined }])).toBeNull();
  });
});
