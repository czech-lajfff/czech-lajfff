import { describe, expect, it } from 'vitest';
import { rateIntersectionFlow } from '../../src/missions/policeIntersectionLogic';

const rate = (passages: number, waitingSeconds: number, elapsedSeconds: number, conflicts: number) =>
  rateIntersectionFlow({ passages, waitingSeconds, elapsedSeconds, conflicts });

describe('policeIntersectionLogic rateIntersectionFlow', () => {
  it('plný průjezd bez konfliktů a s malým čekáním dává 99 bodů a pět hvězd', () => {
    // Průtok capped na 100, zpoždění 2 s na vůz: 65 + 98 × 0,35 = 99,3 -> 99.
    expect(rate(12, 6, 60, 0)).toEqual({ score: 99, stars: 5, averageWait: 0.5 });
  });

  it('bez dokončeného průjezdu je průměrné čekání celkové čekání a body padají stropem zpoždění', () => {
    const result = rate(0, 120, 60, 0);
    expect(result.averageWait).toBe(120);
    expect(result.score).toBe(16);
    expect(result.stars).toBe(1);
  });

  it('záporné vstupy se oříznou na nulu a nulový uplynulý čas na sekundu', () => {
    expect(rate(-5, -10, 0, -2)).toEqual({ score: 35, stars: 2, averageWait: 0 });
    // 10 průjezdů za oříznutou 1 s: průtok na stropu, skóre 100.
    expect(rate(10, 0, 0, 0)).toEqual({ score: 100, stars: 5, averageWait: 0 });
  });

  it('každý konflikt odečte 40 bodů až po strop 100', () => {
    expect(rate(12, 6, 60, 1).score).toBe(59);
    expect(rate(12, 6, 60, 1).stars).toBe(3);
    expect(rate(12, 6, 60, 2).score).toBe(19);
    expect(rate(12, 6, 60, 3)).toEqual({ score: 0, stars: 1, averageWait: 0.5 });
  });

  it('srážka zpoždění má strop 55 bodů: dlouhá fronta ji nepřekročí', () => {
    // Průměrné čekání 20 s by bez stropu odebralo 80; se stropem: 83,3 × 0,65 + 45 × 0,35 ≈ 70.
    expect(rate(10, 200, 60, 0)).toEqual({ score: 70, stars: 3, averageWait: 20 });
  });

  it('hranice hvězd: skóre 90 je ještě pět hvězd a 75 ještě čtyři', () => {
    // 7 průjezdů / 35 s = průtok na stropě, průměrné čekání 50/7 s.
    expect(rate(7, 50, 35, 0).score).toBe(90);
    expect(rate(7, 50, 35, 0).stars).toBe(5);
    // 8 / 65 s: průtok 61,54 bez čekání.
    expect(rate(8, 0, 65, 0).score).toBe(75);
    expect(rate(8, 0, 65, 0).stars).toBe(4);
  });

  it('hranice hvězd: 55 jsou ještě tři hvězdy, 35 dvě a 34 už jedna', () => {
    expect(rate(4, 0, 65, 0).score).toBe(55);
    expect(rate(4, 0, 65, 0).stars).toBe(3);
    expect(rate(0, 0, 60, 0).score).toBe(35);
    expect(rate(0, 0, 60, 0).stars).toBe(2);
    // Bez průjezdu se čekání 1 s počítá celé na vůz: (100 − 4) × 0,35 = 33,6 -> 34.
    expect(rate(0, 1, 60, 0).score).toBe(34);
    expect(rate(0, 1, 60, 0).stars).toBe(1);
  });
});
