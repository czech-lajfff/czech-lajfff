import { describe, expect, it } from 'vitest';
import {
  archAt, archSpans, CHARLES_SLOPE, charlesProfile, lampSpots, nearestOnDeck, pedestalWidth, pierStations,
  STAIR_HW, STAIR_RISE, stairRuns, statueFrames, type DeckLine,
} from '../../src/world/charlesLayout';
import { CHARLES_LAMPS, CHARLES_STATUES, KAMPA_STAIRS, type CharlesStatue } from '../../src/data/charlesBridge';
import { PEDESTAL_DEPTH } from '../../src/world/charlesStatues';
import { toLocal } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';

// osa podél x (most 100 m, deska ve výšce 10 m), poloviční šířka 5 m; „lat, lon“ = přímo (x, z)
const line: DeckLine = { pts: [0, 0, 100, 0], heights: [10, 10], hw: 5 };
const local = (a: number, b: number): [number, number] => [a, b];
const st = (id: number, x: number, z: number, kind: CharlesStatue['kind'] = 'saint'): CharlesStatue => ({ id, name: `s${id}`, lat: x, lon: z, kind, cast: 'M' });

describe('charlesLayout', () => {
  it('nejbližší bod osy, strana a výška desky', () => {
    const h = nearestOnDeck([line], 30, 6)!;
    expect(h.s).toBeCloseTo(30);
    expect(h.dist).toBeCloseTo(6);
    expect(h.y).toBe(10);
    expect(nearestOnDeck([line], 30, -6)!.side).toBe(-h.side);
  });

  it('podstavec na parapetu čelem k ose, protější sochy dávají jeden pilíř', () => {
    const f = statueFrames([line], [st(1, 30, 5.5), st(2, 31, -5.8), st(3, 62, 5)], local);
    expect(f).toHaveLength(3);
    // střed podstavce: vnitřní líc o 0,1 m před vnitřním lícem parapetu (hw − 0,5)
    expect(Math.abs(f[0].z)).toBeCloseTo(5 - 0.6 + PEDESTAL_DEPTH / 2);
    // lokální +z míří k ose: (sin rotY, cos rotY) má opačné znaménko z než poloha
    expect(Math.cos(f[0].rotY) * f[0].z).toBeLessThan(0);
    expect(Math.cos(f[1].rotY) * f[1].z).toBeLessThan(0);
    expect(pierStations(f, 0).map((v) => Math.round(v))).toEqual([31, 62]);
  });

  it('Bruncvík stojí mimo most a nedává pilíř, sochy daleko od mostu se vynechají', () => {
    const f = statueFrames([line], [st(1, 40, 7.5, 'bruncvik'), st(2, 50, 30)], local);
    expect(f).toHaveLength(1);
    expect(Math.abs(f[0].z)).toBeGreaterThanOrEqual(5.9);
    expect(pierStations(f, 0)).toEqual([]);
  });

  it('lucerny na ose parapetu, ne v podstavcích ani daleko od mostu', () => {
    const frames = statueFrames([line], [st(1, 30, 5.5)], local);
    const l = lampSpots([line], [[15, 4.9], [30, 5], [45, -4.8], [60, 12], [45.5, -4.8]], frames, local);
    expect(l.map((p) => [Math.round(p.x), p.z])).toEqual([[15, 4.75], [45, -4.75]]);
    expect(l.every((p) => p.y === 10)).toBe(true);
    // kruh světla míří přes desku k protějšímu parapetu
    expect(l.map((p) => [Math.round(p.nx * 10) / 10 + 0, Math.round(p.nz * 10) / 10 + 0])).toEqual([[0, -1], [0, 1]]);
  });

  it('data z OSM: 30 soch na parapetech, Bruncvík, lucerny a obsazení postav', () => {
    expect(CHARLES_STATUES.filter((s) => s.kind !== 'bruncvik')).toHaveLength(30);
    expect(new Set(CHARLES_STATUES.map((s) => s.id)).size).toBe(CHARLES_STATUES.length);
    expect(CHARLES_LAMPS.length).toBeGreaterThanOrEqual(37);
    for (const s of CHARLES_STATUES) {
      if (s.kind === 'saint') expect(s.cast, s.name).toMatch(/^[MSW][mswca]*$/);
      if (s.kind === 'group') expect(s.cast, s.name).toMatch(/^[MSWmsw]{2,}$/);
      // všechny uzly leží u mostu (Staroměstská věž → Malostranská věž)
      const [x, z] = toLocal(s.lat, s.lon);
      expect(x, s.name).toBeGreaterThan(-1040);
      expect(x, s.name).toBeLessThan(-540);
      expect(z).toBeGreaterThan(0);
    }
  });

  it('oblouky mezi líci pilířů a od opěr, krátká rozpětí vynechá', () => {
    expect(archSpans([30, 60], 3.2, 5, 90)).toEqual([{ s0: 5, s1: 26.8 }, { s0: 33.2, s1: 56.8 }, { s0: 63.2, s1: 90 }]);
    // opěra blíž než 4 m k líci pilíře, bez opěry na konci
    expect(archSpans([30, 60], 3.2, 25, null)).toEqual([{ s0: 33.2, s1: 56.8 }]);
  });

  it('segmentový oblouk: vrchol uprostřed, paty na úrovni vzepětí, normála k ose oblouku', () => {
    const top = archAt(0, 20, 5, 3, 10), foot = archAt(0, 20, 5, 3, 0);
    expect(top.y).toBeCloseTo(5);
    expect(top.ny).toBeCloseTo(-1);
    expect(foot.y).toBeCloseTo(2);
    // u levé paty míří normála dolů a doprava (do světla oblouku)
    expect(foot.ns).toBeGreaterThan(0);
    expect(foot.ny).toBeLessThan(0);
    // vzepětí nejvýš polovina rozpětí (půlkruh)
    expect(archAt(0, 10, 10, 8, 0).y).toBeCloseTo(5);
  });

  it('profil desky: od úrovně ulice nájezdy na plošinu, zlomy zaoblené', () => {
    const L = 500, h = (s: number) => charlesProfile(s, L, 4, 6, 11.4);
    expect(h(0)).toBeCloseTo(4);
    expect(h(L)).toBeCloseTo(6);
    expect(h(250)).toBeCloseTo(11.4);
    // nájezd se sklonem CHARLES_SLOPE, u zlomu pod plošinou i pod přímkou nájezdu (zaoblení)
    expect(h(50)).toBeCloseTo(4 + 50 * CHARLES_SLOPE);
    const knee = (11.4 - 4) / CHARLES_SLOPE;
    expect(h(knee)).toBeLessThan(11.4);
    expect(h(knee)).toBeGreaterThan(11);
    // spojitý a nikde strmější než nájezd
    for (let s = 0; s < L; s += 1) expect(Math.abs(h(s + 1) - h(s))).toBeLessThanOrEqual(CHARLES_SLOPE + 1e-9);
  });

  it('schodiště na Kampu: 50 schodů, ramena vně mostu, nástup na desku', () => {
    expect(KAMPA_STAIRS.reduce((n, f) => n + f.steps, 0)).toBe(100);
    // most podél x, schodiště jižně (z > 0), horní ramena v OSM zasahují do mostu (z = 4)
    const flights = [
      { from: [0, 8] as [number, number], to: [-14, 7] as [number, number], steps: 25 },
      { from: [-14, 4.5] as [number, number], to: [0, 4] as [number, number], steps: 25 },
    ];
    const deck: DeckLine = { pts: [-50, 0, 50, 0], heights: [0, 0], hw: 5 };
    const runs = stairRuns(flights, 3, deck);
    expect(runs).toHaveLength(4);
    const [lo, landing, up, entry] = runs;
    expect(lo.ha).toBe(3);
    expect(lo.hb).toBeCloseTo(3 + 25 * STAIR_RISE);
    expect(landing.ha).toBe(lo.hb);
    expect(up.hb).toBeCloseTo(3 + 50 * STAIR_RISE);
    // horní rameno celou šířkou vně líce mostu
    expect(Math.min(up.az, up.bz) - STAIR_HW).toBeGreaterThanOrEqual(5);
    // nástup z horního konce na desku ve výšce horního konce
    expect(entry.ha).toBe(up.hb);
    expect(entry.bz).toBeLessThan(5);
    expect(Math.hypot(entry.ax - up.bx, entry.az - up.bz)).toBeCloseTo(0);
  });
});

describe('katalog charlesBridge', () => {
  it('sochy mají jedinečná OSM id, platné druhy a souřadnice uvnitř herního výřezu', () => {
    const ids = CHARLES_STATUES.map(s => s.id);
    expect(CHARLES_STATUES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of CHARLES_STATUES) {
      expect(['saint', 'group', 'calvary', 'luitgarda', 'pieta', 'nepomuk', 'bruncvik'], s.name).toContain(s.kind);
      expect(s.lat, s.name).toBeGreaterThanOrEqual(BBOX.south);
      expect(s.lat, s.name).toBeLessThanOrEqual(BBOX.north);
      expect(s.lon, s.name).toBeGreaterThanOrEqual(BBOX.west);
      expect(s.lon, s.name).toBeLessThanOrEqual(BBOX.east);
      if (s.cast !== undefined) expect(s.cast, s.name).toMatch(/^[A-Za-z]+$/);
      expect(s.name.trim().length, s.id.toString()).toBeGreaterThan(0);
    }
  });

  it('Bruncvík a sv. Jan Nepomucký jsou v katalogu právě jednou', () => {
    expect(CHARLES_STATUES.filter(s => s.kind === 'bruncvik')).toHaveLength(1);
    expect(CHARLES_STATUES.filter(s => s.kind === 'nepomuk')).toHaveLength(1);
  });

  it('lucerny jsou jedinečné páry souřadnic uvnitř herního výřezu', () => {
    expect(CHARLES_LAMPS.length).toBeGreaterThanOrEqual(37);
    const keys = CHARLES_LAMPS.map(([lat, lon]) => `${lat},${lon}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [lat, lon] of CHARLES_LAMPS) {
      expect(Number.isFinite(lat) && Number.isFinite(lon)).toBe(true);
      expect(lat).toBeGreaterThanOrEqual(BBOX.south);
      expect(lat).toBeLessThanOrEqual(BBOX.north);
      expect(lon).toBeGreaterThanOrEqual(BBOX.west);
      expect(lon).toBeLessThanOrEqual(BBOX.east);
    }
  });

  it('schodiště na Kampu mají čtyři ramena po 25 schodech s různými konci uvnitř výřezu', () => {
    expect(KAMPA_STAIRS).toHaveLength(4);
    for (const stair of KAMPA_STAIRS) {
      expect(stair.steps).toBe(25);
      expect(stair.from).not.toEqual(stair.to);
      for (const [lat, lon] of [stair.from, stair.to]) {
        expect(lat).toBeGreaterThanOrEqual(BBOX.south);
        expect(lat).toBeLessThanOrEqual(BBOX.north);
        expect(lon).toBeGreaterThanOrEqual(BBOX.west);
        expect(lon).toBeLessThanOrEqual(BBOX.east);
      }
    }
  });
});

describe('pedestalWidth', () => {
  const statue = (kind: CharlesStatue['kind'], cast?: string) => ({ ...st(1, 0, 0, kind), cast });

  it('Bruncvík má všechny druhy obsazení úzký podstavec 1,2 m', () => {
    expect(pedestalWidth(statue('bruncvik'))).toBe(1.2);
    expect(pedestalWidth(statue('bruncvik', 'MMMM'))).toBe(1.2);
  });

  it('sousoší se šířkou stupňuje podle počtu postav v obsazení', () => {
    expect(pedestalWidth(statue('group', 'M'))).toBe(2.3);
    expect(pedestalWidth(statue('group', 'MS'))).toBe(2.9);
    expect(pedestalWidth(statue('group', 'WWW'))).toBe(3.6);
    expect(pedestalWidth(statue('group', 'MMSm'))).toBe(3.6);
  });

  it('sousoší bez obsazení počítá se třemi postavami a prázdné obsazení se třemi nepočítá', () => {
    expect(pedestalWidth(statue('group'))).toBe(3.6);
    expect(pedestalWidth(statue('group', ''))).toBe(2.3);
  });

  it('u světce dítě v náručí šířku nezvětšuje, dospělí a andělé ano', () => {
    expect(pedestalWidth(statue('saint', 'M'))).toBe(2.3);
    expect(pedestalWidth(statue('saint', 'Mc'))).toBe(2.3);
    expect(pedestalWidth(statue('saint', 'Wc'))).toBe(2.3);
    expect(pedestalWidth(statue('saint', 'Ma'))).toBe(2.9);
    expect(pedestalWidth(statue('saint', 'Wcm'))).toBe(2.9);
    expect(pedestalWidth(statue('saint', 'Maa'))).toBe(3.6);
    expect(pedestalWidth(statue('saint', 'Wcmm'))).toBe(3.6);
    expect(pedestalWidth(statue('saint'))).toBe(2.3);
  });

  it('ostatní druhy mají vždy šířku pro tři postavy bez ohledu na obsazení', () => {
    for (const kind of ['calvary', 'luitgarda', 'pieta', 'nepomuk'] as const) {
      expect(pedestalWidth(statue(kind, 'M'))).toBe(3.6);
      expect(pedestalWidth(statue(kind, 'MMMMM'))).toBe(3.6);
    }
  });
});
