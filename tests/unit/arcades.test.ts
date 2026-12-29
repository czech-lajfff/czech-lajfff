import { describe, expect, it } from 'vitest';
import { backRange,
  ARCADE_H, ARCADE_PIER, ARCADE_T, arcadeBays, arcadeCandidate, arcadeOpenings, arcadeSegments,
  addHalls, arcadesForBuildings, findArcades, type ArcadeSpan,
} from '../../src/world/arcades';
import { buildTileGeometry } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';

// řadový dům 20 × 12 m, fasáda na severu (z = 0), náměstí před ní (z < 0); obrys CCW i CW
const house = [0, 0, 0, 12, 20, 12, 20, 0];
const houseCw = [0, 0, 20, 0, 20, 12, 0, 12];
// cesta podloubím 1,8 m za fasádou po celé délce domu a dál do sousedů
const walk = { p: [-10, 1.8, 30, 1.8], w: 2.5 };

describe('findArcades', () => {
  it('cesta souběžná s fasádou uvnitř domu = podloubí po celé hraně, hloubka osa + polovina šířky', () => {
    for (const ring of [house, houseCw]) {
      const a = findArcades(ring, [walk]);
      expect(a).toHaveLength(1);
      const i = a[0].edge, n = ring.length / 2;
      // hrana fasády leží na z = 0
      expect(ring[i * 2 + 1]).toBe(0);
      expect(ring[((i + 1) % n) * 2 + 1]).toBe(0);
      expect(a[0].t0).toBe(0);
      expect(a[0].t1).toBeCloseTo(20);
      expect(a[0].depth).toBeCloseTo(1.8 + 1.25);
    }
  });

  it('průchod napříč domem ani cesta hluboko uvnitř podloubí nejsou', () => {
    expect(findArcades(house, [{ p: [10, -5, 10, 17], w: 2.5 }])).toEqual([]);
    expect(findArcades(house, [{ p: [-10, 6, 30, 6], w: 2.5 }])).toEqual([]);
    // cesta před domem (na náměstí), ne pod ním
    expect(findArcades(house, [{ p: [-10, -2, 30, -2], w: 2.5 }])).toEqual([]);
  });

  it('podloubí jen v části hrany; před fasádou musí být volno', () => {
    const a = findArcades(house, [{ p: [8, 1.8, 30, 1.8], w: 2.5 }]);
    expect(a).toHaveLength(1);
    expect(a[0].t0 === 0 ? 20 - a[0].t1 : a[0].t0).toBeCloseTo(8);
    expect(findArcades(house, [walk], (x, z) => z < 0)).toEqual([]);
  });

  it('lom fasády: úsek kousek za rohem navazuje na podloubí sousední hrany', () => {
    // fasáda zalomená v bodě (10, 0) o ~11°, cesta začíná na druhé hraně až 2,5 m za rohem
    const bent = [0, 0, 0, 12, 20, 14, 20, 2, 10, 0];
    const a = findArcades(bent, [{ p: [-5, 1.8, 10, 1.8], w: 2.5 }, { p: [12.4, 2.3, 25, 4.8], w: 2.5 }]);
    expect(a).toHaveLength(2);
    const second = a.find((s) => s.edge === 3)!;
    expect(second.t0).toBe(0);
  });
});

describe('arcadeOpenings a arcadeBays', () => {
  it('celé podloubí otevře i konce bočních stěn do hloubky chodby, příčné stěny nejsou', () => {
    const a = findArcades(house, [walk]);
    const { spans, walls } = arcadeOpenings(house, a);
    expect(spans.size).toBe(3);
    expect(walls).toEqual([{ start: false, end: false }]);
    for (const [e, list] of spans) if (e !== a[0].edge) expect(list[0][1] - list[0][0]).toBeCloseTo(a[0].depth);
  });

  // Levá stěna ustupuje do domu, pravá z něj vyčnívá, obojí 2 m na 12 m.
  it.each([
    { order: 'po směru', p: [0, 0, 2, 12, 22, 12, 20, 0] },
    { order: 'proti směru', p: [0, 0, 20, 0, 22, 12, 2, 12] },
  ])('šikmá boční stěna: strop i zadní stěna podloubí končí přesně u ní ($order)', ({ p }) => {
    const arcades = findArcades(p, [walk]), rec = { id: 11, h: 9, p, roof: 'flat' }, side = (x: number, z: number) => x - z / 6;
    expect(arcades).toHaveLength(1);
    const { position: P, normal: N } = buildTileGeometry([{ rec, base: 0, top: 9, arcades }] as never, () => false)!;
    const ends = (pick: (i: number) => boolean) => { const u: number[] = []; for (let i = 0; i < P.length / 3; i++) if (pick(i)) u.push(side(P[i * 3], P[i * 3 + 2])); return [Math.min(...u), Math.max(...u)]; };
    const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
    const ceiling = ends((i) => N[i * 3 + 1] < -0.5 && near(P[i * 3 + 1], ARCADE_H)), rear = ends((i) => near(P[i * 3 + 2], arcades[0].depth) && near(P[i * 3 + 1], ARCADE_H));
    for (const [min, max] of [ceiling, rear]) { expect(min).toBeCloseTo(0, 1); expect(max).toBeCloseTo(20, 1); }
    const { walls } = arcadeSegments(p, arcades[0], arcadeOpenings(p, arcades).walls[0]);
    const u = walls.flatMap(([ax, az, bx, bz]) => [side(ax, az), side(bx, bz)]);
    expect(Math.min(...u)).toBeCloseTo(0, 1); expect(Math.max(...u)).toBeCloseTo(20, 1);
  });

  it('podloubí končící uprostřed hrany má příčnou stěnu', () => {
    const a = findArcades(house, [{ p: [8, 1.8, 30, 1.8], w: 2.5 }]);
    const { walls } = arcadeOpenings(house, a);
    expect(walls[0].start || walls[0].end).toBe(true);
  });

  it('pole 3–4,5 m, otvory mezi pilíři uvnitř úseku', () => {
    for (const L of [4, 7.5, 12, 20, 37]) {
      const { centers, half } = arcadeBays(L);
      expect(centers.length).toBeGreaterThan(0);
      expect(centers[0] - half).toBeGreaterThan(0.3);
      expect(centers[centers.length - 1] + half).toBeLessThan(L - 0.3);
      if (centers.length > 1) expect(centers[1] - centers[0]).toBeGreaterThan(2.5);
    }
  });
});

describe('podloubí v kolizích', () => {
  const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
  const bridges = { walls: [], deckAt: () => null };
  const info = (id: number, p: number[]) => ({ rec: { id, h: 15, p }, base: 0, top: 15 });

  it('pod oblouky se projde, zadní stěna a pilíře zastaví; chodba není uvnitř budovy', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('a', [{ ...info(1, house), arcades: arcadesForBuildings([{ id: 1, h: 15, p: house }], [walk])[0] }] as never);
    const a = findArcades(house, [walk]);
    const { centers } = arcadeBays(a[0].t1 - a[0].t0);
    // otvor: z náměstí do chodby bez nárazu
    const x = centers[0];
    expect(c.resolve(x, 0.2, 0.35, 0).hit).toBe(false);
    expect(c.resolve(x, 1.8, 0.35, 0).hit).toBe(false);
    expect(c.inside(x, 1.8, 0)).toBe(false);
    // zadní stěna v hloubce chodby, za ní dům
    expect(c.resolve(x, a[0].depth - 0.1, 0.35, 0).hit).toBe(true);
    expect(c.inside(x, 8, 0)).toBe(true);
    // pilíř na kraji
    expect(c.resolve(0.3, 0.25, 0.35, 0).hit).toBe(true);
    // fasáda nad podloubím pořád blokuje (výška patra)
    expect(c.resolve(x, 0.1, 0.35, ARCADE_H + 1).hit).toBe(true);
  });

  it('úsečky podloubí: pilíře v čelní stěně a zadní stěna v hloubce chodby', () => {
    const a = findArcades(house, [walk]);
    const { piers, walls } = arcadeSegments(house, a[0], { start: false, end: false });
    expect(piers.length).toBe(arcadeBays(20).centers.length + 1);
    expect(walls).toHaveLength(1);
    expect(walls[0][1]).toBeCloseTo(a[0].depth);
    expect(walls[0][3]).toBeCloseTo(a[0].depth);
  });

  it('výběr budov dlaždice: soused před fasádou podloubí zruší, kostel a nízké stavby se přeskočí', () => {
    const shed = { id: 3, h: 3, p: [0, 0, 0, 12, 20, 12, 20, 0] };
    const res = arcadesForBuildings([{ id: 1, h: 15, p: house }, shed], [walk]);
    expect(res[0]).toHaveLength(1);
    expect(res[1]).toEqual([]);
    const blocker = { id: 2, h: 15, p: [-5, -6, 25, -6, 25, -1, -5, -1] };
    expect(arcadesForBuildings([{ id: 1, h: 15, p: house }, blocker], [walk])[0]).toEqual([]);
    expect(arcadesForBuildings([{ id: 1, h: 15, p: house }], [walk], () => true)[0]).toEqual([]);
  });
});

describe('geometrie podloubí', () => {
  it('dům s podloubím: oblouky a chodba přidají stovky trojúhelníků, nic pod okapem nechybí, žádné NaN', async () => {
    const { buildTileGeometry, markArcades } = await import('../../src/world/buildingGeometry');
    const mk = () => [{ rec: { id: 11, h: 15, p: house, roof: 'flat' }, base: 0, top: 15 }] as never as import('../../src/world/buildingGeometry').PlacedBuilding[];
    const plain = mk(), arc = mk();
    markArcades(arc, [{ ...walk, arc: 1 }]);
    expect(arc[0].arcades).toHaveLength(1);
    const g0 = buildTileGeometry(plain, () => false)!, g1 = buildTileGeometry(arc, () => false)!;
    const t0 = g0.index.length / 3, t1 = g1.index.length / 3;
    expect(t1 - t0).toBeGreaterThan(100);
    expect(t1 - t0).toBeLessThan(600);
    expect(Array.from(g1.position).every(Number.isFinite)).toBe(true);
    // přední strany: normála vrcholu souhlasí s orientací trojúhelníku (stěny ven z chodby, klenba dolů)
    const P = g1.position, N = g1.normal, I = g1.index;
    let bad = 0;
    for (let k = t0 * 3; k < I.length; k += 3) {
      const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * N[a] + cy * N[a + 1] + cz * N[a + 2] < -1e-6) bad++;
    }
    expect(bad).toBe(0);
  });

  it('strop úzkého křídla s podloubím po obou stranách nemá uprostřed škvíru, i když strany nejsou rovnoběžné', async () => {
    const { buildTileGeometry } = await import('../../src/world/buildingGeometry');
    const p = [0, 0, 0, 3.9, 24, 4.1, 24, 0]; // na východě širší o 0,2 m
    const arcades = findArcades(p, [{ p: [-5, 2, 30, 2], w: 2.5 }]);
    expect(arcades.map((a) => a.through)).toEqual([true, true]);
    const { position: P, index: I } = buildTileGeometry([{ rec: { id: 11, h: 9, p, roof: 'flat' }, base: 0, top: 9, arcades }] as never, () => false)!;
    const covered = (x: number, z: number) => {
      for (let k = 0; k < I.length; k += 3) {
        const v = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3];
        if (v.some((i) => P[i + 1] < ARCADE_H - 0.01 || P[i + 1] > ARCADE_H + 1)) continue;
        const side = v.map((i, m) => { const j = v[(m + 1) % 3]; return (P[j] - P[i]) * (z - P[i + 2]) - (P[j + 2] - P[i + 2]) * (x - P[i]); });
        if (side.every((q) => q >= -1e-6) || side.every((q) => q <= 1e-6)) return true;
      }
      return false;
    };
    const gaps: string[] = [];
    for (let x = 0.25; x < 24; x += 0.5) for (let z = 1.8; z < 2.3; z += 0.02) if (!covered(x, z)) gaps.push(`${x}, ${z.toFixed(2)}`);
    expect(gaps).toEqual([]);
  });

  it('strop na vnitřním rohu dvou podloubí je celý a míří dolů', async () => {
    const { buildTileGeometry } = await import('../../src/world/buildingGeometry');
    // dům do L, podloubí do dvora po obou vnitřních stranách
    const p = [0, 0, 0, 20, 20, 20, 20, 12, 8, 12, 8, 0];
    const arcades: ArcadeSpan[] = [{ edge: 3, t0: 0, t1: 12, depth: 3 }, { edge: 4, t0: 0, t1: 12, depth: 3 }];
    const link = arcadeOpenings(p, arcades).walls.flatMap((w) => w.links ?? []);
    expect(link).toHaveLength(1);
    expect(link[0].mid).toBeDefined();
    const { position: P, index: I } = buildTileGeometry([{ rec: { id: 11, h: 9, p, roof: 'flat' }, base: 0, top: 9, arcades }] as never, () => false)!;
    const covered = (x: number, z: number) => {
      for (let k = 0; k < I.length; k += 3) {
        const v = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3];
        if (v.some((i) => P[i + 1] < ARCADE_H - 0.01 || P[i + 1] > ARCADE_H + 1)) continue;
        // jen strana viditelná zdola
        if (v.every((i, m) => { const j = v[(m + 1) % 3]; return (P[j] - P[i]) * (z - P[i + 2]) - (P[j + 2] - P[i + 2]) * (x - P[i]) >= -1e-6; })) return true;
      }
      return false;
    };
    const gaps: string[] = [];
    for (let x = 5.05; x < 7.45; x += 0.1) for (let z = 12.55; z < 14.95; z += 0.1) if (!covered(x, z)) gaps.push(`${x.toFixed(2)}, ${z.toFixed(2)}`);
    expect(gaps).toEqual([]);
  });

  it('omítka se na žádné svislé ploše ani podhledu neroztáhne do pruhů', async () => {
    const { buildTileGeometry, markArcades } = await import('../../src/world/buildingGeometry');
    const arc = [{ rec: { id: 11, h: 15, p: house, roof: 'flat' }, base: 0, top: 15 }] as never as import('../../src/world/buildingGeometry').PlacedBuilding[];
    markArcades(arc, [{ ...walk, arc: 1 }]);
    const { position: P, extra: F, index: I } = buildTileGeometry(arc, () => false)!;
    const area = (a: number[], b: number[]) => Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
    const STEP = 4;
    let walls = 0, worst = Infinity;
    for (let k = 0; k < I.length; k += 3) {
      const [a, b, c] = [I[k], I[k + 1], I[k + 2]];
      if ([a, b, c].every((v) => F[v * STEP + 1] === -1)) continue; // klenba nemá souřadnice zdi
      if (Math.max(P[a * 3 + 1], P[b * 3 + 1], P[c * 3 + 1]) > ARCADE_H + 0.01) continue; // jen podloubí
      const d = (q: ArrayLike<number>, step: number, i: number, n: number) => Array.from({ length: 3 }, (_, m) => m < n ? q[i * step + m] - q[a * step + m] : 0);
      const real = area(d(P, 3, b, 3), d(P, 3, c, 3)), painted = area(d(F, STEP, b, 2), d(F, STEP, c, 2));
      if (real < 1e-3) continue;
      walls++; worst = Math.min(worst, painted / real);
    }
    expect(walls).toBeGreaterThan(100);
    expect(worst).toBeGreaterThan(0.45);
  });
});

describe('konce podloubí', () => {
  // obrys s opěrnými pilíři vystouplými o 0,6 m: na nárožích a uprostřed mezi dvěma podloubími
  const corners = [0, -0.6, 0, 12, 20, 12, 20, -0.6, 18.8, -0.6, 18.8, 0, 1.2, 0, 1.2, -0.6];
  const middle = [0, 0, 0, 12, 20, 12, 20, 0, 10.6, 0, 10.6, -0.6, 9.4, -0.6, 9.4, 0];
  // roh uskočený o 1 m dovnitř, boční stěna začíná až za ním
  const step = [0, 0, 0, 12, 21, 12, 21, 1, 20, 1, 20, 0];
  const mirror = (p: number[]) => { const out: number[] = []; for (let k = p.length - 2; k >= 0; k -= 2) out.push(p[k], p[k + 1]); return out; };

  it('vystouplý pilíř má boky plné a chodba za ním pokračuje k boční stěně', () => {
    for (const ring of [corners, mirror(corners)]) {
      const a = findArcades(ring, [walk]), { spans, walls } = arcadeOpenings(ring, a);
      expect(a).toHaveLength(1);
      expect(walls[0]).toMatchObject({ start: false, end: false });
      expect(walls[0].links).toHaveLength(2);
      for (const [e, list] of spans) {
        const j = (e + 1) % (ring.length / 2), len = Math.hypot(ring[j * 2] - ring[e * 2], ring[j * 2 + 1] - ring[e * 2 + 1]);
        expect(len).toBeGreaterThan(5); // krátké boky pilířů se neotevírají
        if (e !== a[0].edge) expect(list[0][1] - list[0][0]).toBeCloseTo(a[0].depth - ARCADE_T);
      }
      expect(arcadeSegments(ring, a[0], walls[0]).walls).toHaveLength(3);
    }
  });

  it('mezi dvěma podloubími jednoho domu se chodba dostaví jednou', () => {
    for (const ring of [middle, mirror(middle)]) {
      const a = findArcades(ring, [walk]), { walls } = arcadeOpenings(ring, a);
      expect(a).toHaveLength(2);
      expect(walls.every((w) => !w.start && !w.end)).toBe(true);
      expect(walls.flatMap((w) => w.links ?? [])).toHaveLength(1);
    }
  });

  it('kde fasáda pokračuje daleko za podloubím, chodbu zavře příčná stěna', () => {
    const long = [-8, -0.6, -8, 12, 20, 12, 20, 0, 0, 0, 0, -0.6];
    const { walls } = arcadeOpenings(long, findArcades(long, [{ p: [0, 1.8, 30, 1.8], w: 2.5 }]));
    expect(walls).toHaveLength(1);
    expect([walls[0].start, walls[0].end].filter(Boolean)).toHaveLength(1);
    expect(walls[0].links ?? []).toEqual([]);
  });

  it('krátký kus fasády za pilířem patří k podloubí, samostatný ne', () => {
    const ring = [0, 0, 0, 12, 20, 12, 20, 0, 4.2, 0, 4.2, -0.6, 3, -0.6, 3, 0];
    expect(findArcades(ring, [walk])).toHaveLength(2);
    expect(findArcades([0, 0, 0, 12, 3, 12, 3, 0], [walk])).toEqual([]);
  });

  it('za vystouplým pilířem se v kolizích projde ven z domu', () => {
    const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    c.addTile('a', [{ rec: { id: 1, h: 15, p: corners }, base: 0, top: 15, arcades: findArcades(corners, [walk]) }] as never);
    for (let x = -2; x <= 22; x += 0.5) expect(c.resolve(x, 1.8, 0.35, 0).hit, `x ${x}`).toBe(false);
    expect(c.resolve(0.1, -0.3, 0.35, 0).hit).toBe(true);
  });

  it('cesta za koncem podloubí vede domem dál: místo příčné stěny je chodba ven, za zdí souseda slepá', () => {
    // fasáda na z = 0 ustupuje v x = 12 o 6 m dovnitř a cesta tam pokračuje šikmo k boční stěně
    const wide = [0, 0, 0, 12, 30, 12, 30, -6, 12, -6, 12, 0], path = { p: [-5, 1.8, 11, 1.8, 14, 4, 40, 4], w: 2.5 };
    const spans = findArcades(wide, [path]);
    expect(spans.map((s) => s.edge)).toEqual([5]);
    expect(arcadeOpenings(wide, spans).walls[0].start).toBe(true);
    const near = addHalls(wide, spans, [{ p: [-5, 1.8, 11, 1.8, 16, 4, 16, 20], w: 2.5 }]);
    const hall = near[0].halls!.start!, open = arcadeOpenings(wide, near);
    expect(hall.tops).toHaveLength(2);
    expect(open.walls[0].start).toBe(false);
    expect(open.spans.get(1)).toEqual([[expect.closeTo(14.75), expect.closeTo(17.25)]]);
    const wall = addHalls(wide, spans, [{ p: [-5, 1.8, 11, 1.8, 16, 4, 16, 20], w: 2.5 }], [], (_, z) => z > 12)[0].halls!.start!;
    expect(wall.opens).toEqual([]);
    expect(wall.walls).toHaveLength(hall.walls.length + 1);
    // cesta delší než 18 m uvnitř domu příčnou stěnu nechá
    expect(addHalls(wide, spans, [{ p: [-5, 1.8, 11, 1.8, 14, 4, 28, 4, 28, 11], w: 2.5 }])[0].halls).toBeUndefined();
  });

  it('nároží dvou podloubí: zadní stěny končí ve svém průsečíku a nepřehradí chodbu', () => {
    const both = findArcades(house, [{ p: [-5, 1.8, 18.2, 1.8, 18.2, 20], w: 2.5 }]);
    const { walls } = arcadeOpenings(house, both);
    expect(both).toHaveLength(2);
    const backs = both.map((s, k) => arcadeSegments(house, s, walls[k]).walls[0]), D = 1.8 + 1.25;
    for (const b of backs) expect([[b[0], b[1]], [b[2], b[3]]]).toContainEqual([expect.closeTo(20 - D), expect.closeTo(D)]);
    for (const b of backs) expect(Math.max(b[0], b[2])).toBeLessThanOrEqual(20 - D + 1e-6);
  });

  it('zalomená boční stěna: strop nevyčnívá před roh a sleduje lom', async () => {
    const bent = [0, 0, 20, 0, 20, 2, 19, 4, 19, 14, 0, 14], a = findArcades(bent, [{ p: [-5, 1.8, 25, 1.8], w: 2.5 }]), { walls } = arcadeOpenings(bent, a);
    expect(a).toHaveLength(1);
    const s = walls[0].skew!.end!, k = walls[0].knee!.end!;
    expect(s[0]).toBeCloseTo(0); expect(s[1]).toBeCloseTo(-(a[0].depth - 2) / 2);
    expect(k[0]).toBeCloseTo(0); expect(k[1]).toBeCloseTo(2);
    const { buildTileGeometry, markArcades } = await import('../../src/world/buildingGeometry');
    const { pointInRing } = await import('../../src/core/util');
    const placed = [{ rec: { id: 11, h: 15, p: bent, roof: 'flat' }, base: 0, top: 15 }] as never as import('../../src/world/buildingGeometry').PlacedBuilding[];
    markArcades(placed, [{ p: [-5, 1.8, 25, 1.8], w: 2.5, arc: 1 }] as never);
    const { position: P, normal: N } = buildTileGeometry(placed, () => false)!, ceiling: number[][] = [];
    for (let i = 0; i < P.length; i += 3) if (N[i + 1] < -0.9 && P[i + 1] > 3 && P[i + 1] < 5) ceiling.push([P[i], P[i + 2]]);
    expect(ceiling.length).toBeGreaterThan(8);
    // o chlup dovnitř kvůli bodům přímo na obrysu
    for (const [x, z] of ceiling) expect(pointInRing(x + (10 - x) * 1e-4, z + (7 - z) * 1e-4, bent), `${x} ${z}`).toBe(true);
    expect(ceiling.some(([x, z]) => Math.abs(x - 20) < 1e-3 && Math.abs(z - 2) < 1e-3)).toBe(true);
  });

  it('úzké křídlo s podloubím z obou stran má společnou chodbu bez zadních stěn', () => {
    const wing = [0, 0, 0, 4, 20, 4, 20, 0], a = findArcades(wing, [{ p: [-5, 2, 25, 2], w: 2.5 }]), { walls } = arcadeOpenings(wing, a);
    expect(a.map((s) => [s.through, s.depth])).toEqual([[true, 2], [true, 2]]);
    a.forEach((s, k) => expect(arcadeSegments(wing, s, walls[k]).walls).toEqual([]));
  });

  it('z ulice ani z chodby není nikde vidět rub stěny (dům není otevřený dovnitř)', async () => {
    const { buildTileGeometry, markArcades } = await import('../../src/world/buildingGeometry');
    for (const ring of [house, corners, mirror(corners), middle, step]) {
      const placed = [{ rec: { id: 11, h: 15, p: ring, roof: 'flat' }, base: 0, top: 15 }] as never as import('../../src/world/buildingGeometry').PlacedBuilding[];
      markArcades(placed, [{ ...walk, arc: 1 }]);
      const g = buildTileGeometry(placed, () => false)!, P = g.position, y = 1.6;
      // řez přízemím ve výšce očí: úsečky s přední stranou podle orientace trojúhelníku
      const cut: number[][] = [];
      for (let k = 0; k < g.index.length; k += 3) {
        const v = [0, 1, 2].map((q) => { const i = g.index[k + q] * 3; return [P[i], P[i + 1], P[i + 2]]; });
        const nx = (v[1][1] - v[0][1]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][1] - v[0][1]);
        const nz = (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[1][1] - v[0][1]) * (v[2][0] - v[0][0]);
        const at: number[] = [];
        for (let q = 0; q < 3; q++) {
          const a = v[q], b = v[(q + 1) % 3];
          if ((a[1] > y) !== (b[1] > y)) { const f = (y - a[1]) / (b[1] - a[1]); at.push(a[0] + (b[0] - a[0]) * f, a[2] + (b[2] - a[2]) * f); }
        }
        if (at.length === 4) cut.push([...at, nx, nz]);
      }
      let seen = 0;
      const holes: string[] = [];
      for (const [x, z] of [[-3, 1.8], [23, 1.8], [-3, -3], [5, -4], [14, -4], [23, -3], [3, 1.8], [10, 1.8], [17, 1.8]]) for (let r = 0; r < 360; r++) {
        const t = (r + 0.37) * Math.PI / 180, dx = Math.cos(t), dz = Math.sin(t);
        let best = Infinity, front = true;
        for (const [ax, az, bx, bz, nx, nz] of cut) {
          const ex = bx - ax, ez = bz - az, det = dx * ez - dz * ex;
          if (Math.abs(det) < 1e-9) continue;
          const d = ((ax - x) * ez - (az - z) * ex) / det, s = ((ax - x) * dz - (az - z) * dx) / det;
          if (d < 1e-4 || d > best + 1e-3 || s < 0 || s > 1) continue;
          // líc a rub téže zdi v jedné rovině: vidět je líc
          const faces = nx * dx + nz * dz < 0;
          front = d < best - 1e-3 ? faces : front || faces; best = Math.min(best, d);
        }
        if (best < Infinity) seen++;
        if (!front) holes.push(`${x} ${z} úhel ${r}`);
      }
      expect(seen).toBeGreaterThan(500);
      expect(holes, ring.join(' ')).toEqual([]);
    }
  }, 30_000);
});

describe('backRange', () => {
  it('každý konec zadní stěny se řídí zvlášť: sousedním podloubím, nebo šikmou boční stěnou', () => {
    const ends = { start: false, end: false, skew: { start: [0.1, 0.31] as [number, number], end: [-0.1, -0.27] as [number, number] } };
    expect(backRange(10, ends)).toEqual([-0.31, 9.73]);
    expect(backRange(10, { ...ends, back: [undefined, 8] })).toEqual([-0.31, 8]);
    expect(backRange(10, { ...ends, back: [2, undefined] })).toEqual([2, 9.73]);
    expect(backRange(10, { start: true, end: true })).toEqual([-0, 10]);
  });
});

describe('arcadeCandidate', () => {
  it('výška alespoň 6 m stačí a těsně pod ní už ne', () => {
    expect(arcadeCandidate({ h: 6 })).toBe(true);
    expect(arcadeCandidate({ h: 20 })).toBe(true);
    expect(arcadeCandidate({ h: 5.999 })).toBe(false);
    expect(arcadeCandidate({ h: 3 })).toBe(false);
  });

  it('chybějící minH se bere jako 0 a budova na něm tedy projde', () => {
    expect(arcadeCandidate({ h: 8, minH: undefined })).toBe(true);
    expect(arcadeCandidate({ h: 8 })).toBe(true);
  });

  it('záporný minH (část pod zemí) kandidaturu nebrání', () => {
    expect(arcadeCandidate({ h: 8, minH: -2 })).toBe(true);
    expect(arcadeCandidate({ h: 6, minH: -0.001 })).toBe(true);
  });

  it('kladný minH budovu bez podloubí vyloučí, i při velké výšce', () => {
    expect(arcadeCandidate({ h: 8, minH: 0.001 })).toBe(false);
    expect(arcadeCandidate({ h: 100, minH: 6 })).toBe(false);
  });

  it('hranice výšky a minH současně: 6 m s nulovým minH projde, s kladným ne', () => {
    expect(arcadeCandidate({ h: 6, minH: 0 })).toBe(true);
    expect(arcadeCandidate({ h: 6, minH: 0.1 })).toBe(false);
    expect(arcadeCandidate({ h: 5.999, minH: 0 })).toBe(false);
  });

  it('šířka pilíře a hloubka podloubí drží návrhové hodnoty', () => {
    expect(ARCADE_PIER).toBe(0.9);
    expect(ARCADE_T).toBe(0.5);
    expect(ARCADE_H).toBe(3.6);
  });
});
