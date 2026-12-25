import { describe, expect, it } from 'vitest';
import { cut, fromJtsk, pathFor, project, section } from '../../tools/ipr-3d/kampa-levels.mjs';

describe('Čertovka – převod a normála A → B', () => {
  // Konce os DI; nezávislý výpočet PROJ se stejnou transformací viz IPR-KAMPA-KOTY.
  it.each([
    [-743737.63, -1042928.82, 187.32, -934.124, 47.195],
    [-743803.80, -1043130.57, 189.46, -972.138, 256.109],
  ])('převede E=%f, N=%f a ponechá Bpv', (e, n, h, x, z) => {
    const point = fromJtsk(e, n, h);
    expect(Math.hypot(point.x - x, point.z - z)).toBeLessThan(0.005);
    expect(point.h).toBe(h);
    expect(() => fromJtsk(n, e, h)).toThrow(/5514/);
  });

  it('měří v metrech i za čelem a při obrácení osy vymění strany', () => {
    const a = { x: 2, z: 1 }, b = { x: 5, z: -3 }, p = { x: 12, z: -4, h: 189 };
    expect(project(a, b, p)).toEqual({ s: 10, n: 5, h: 189 });
    expect(project(b, a, p)).toEqual({ s: -5, n: -5, h: 189 });
    expect(() => project(a, a, p)).toThrow();
  });

  it('na čele drží směr mostu, mimo něj sleduje lom cesty', () => {
    const { frame } = pathFor({ x: 0, z: 0, width: 2, path: [0, 3, 0, 0, 4, 0, 5, 0, 5, 4] });
    expect(frame(-1).at(1)).toEqual([1, 1]);
    expect(frame(0).at(1)).toEqual([0, 1]);
    expect(frame(4).at(1)).toEqual([4, 1]);
    expect(frame(7).at(1)).toEqual([4, 2]);
    expect(frame(7).relative({ x: 4, z: 2, h: 188 })).toEqual({ s: 7, n: 1, h: 188 });
    expect(() => frame(10)).toThrow();
  });
});

describe('Čertovka – průniky bez domýšlení výšek', () => {
  const a = { s: 2, n: -1, h: 188 }, b = { s: 6, n: 3, h: 189 };

  it('interpoluje také proti pořadí bodů a váží podle odstupu, ne průměrem', () => {
    expect(cut(b, a, 3)).toEqual({ n: 0, h: 188.25 });
    expect(cut(a, b, 6)).toEqual({ n: 3, h: 189 });
    expect(section(a, b)).toEqual({ h: 188.25, crossPct: 25 });
  });

  it('neprodlouží osu za konce ani nenahradí chybějící či nulový bod', () => {
    for (const s of [1.99, 6.01, NaN]) expect(cut(a, b, s)).toBeNull();
    expect(cut(a, { ...b, s: 2 }, 2)).toBeNull();
    for (const missing of [null, undefined, { ...b, h: 0 }, { ...b, h: NaN }, { ...b, h: null }]) {
      expect(cut(a, missing, 3)).toBeNull();
      expect(section(a, missing)).toBeNull();
    }
    expect(section(null, b)).toBeNull();
    expect(section(a, { ...b, n: -2 })).toBeNull();
  });
});
