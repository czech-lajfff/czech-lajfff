// Logika dopravní AI (src/roads/trafficLogic.ts) a minihry Kurýr (src/activities/courierLogic.ts).
import { describe, it, expect } from 'vitest';
import { idmAccel, clampAccel, hourFactor, trafficTarget, chooseNext, turnSpeed, laneOffset, lanesPerDirection, mustYield, rankOfClass, angleDelta, spawnWeight, fleeingSpeed, laneEase, parkInterval } from '../../src/roads/trafficLogic';
import { courierTimeLimit, courierBaseReward, courierResult, averageRating, formatClock, houseNumber } from '../../src/activities/courierLogic';

describe('model řidiče (IDM)', () => {
  it('na volné silnici zrychluje k limitu a nad ním brzdí', () => {
    expect(idmAccel(0, 14, Infinity, 0)).toBeGreaterThan(1.5);
    expect(idmAccel(13.9, 14, Infinity, 0)).toBeLessThan(0.1);
    expect(idmAccel(18, 14, Infinity, 0)).toBeLessThan(0);
  });

  it('drží odstup za vozidlem a před stojící překážkou zastaví', () => {
    // stejná rychlost, velká mezera → skoro bez brzdění; malá mezera → brzdí
    expect(idmAccel(10, 14, 60, 0)).toBeGreaterThan(-0.5);
    expect(idmAccel(10, 14, 8, 0)).toBeLessThan(-2);
    // simulace přiblížení k překážce 80 m před vozem
    let v = 12, x = 0;
    for (let t = 0; t < 30; t += 0.05) {
      const a = clampAccel(idmAccel(v, 14, 80 - x - 2.15, v));
      v = Math.max(0, v + a * 0.05);
      x += v * 0.05;
    }
    expect(v).toBeLessThan(0.5);
    expect(x).toBeLessThan(80 - 2.15);
    expect(x).toBeGreaterThan(80 - 2.15 - 6);
  });
});

describe('řidič, který neuposlechne výzvu', () => {
  it('jede jen mírně rychleji a před pomalou kolonou stále brzdí podle IDM', () => {
    expect(fleeingSpeed(15)).toBeCloseTo(16.8);
    expect(fleeingSpeed(40)).toBe(42.5);
    expect(idmAccel(18, fleeingSpeed(20), 8, 15)).toBeLessThan(0);
  });
});

describe('hustota provozu', () => {
  it('špička ráno a odpoledne, v noci málo', () => {
    expect(hourFactor(7.5)).toBeCloseTo(1);
    expect(hourFactor(16.5)).toBeCloseTo(1);
    expect(hourFactor(3)).toBeLessThan(0.2);
    expect(hourFactor(12)).toBeLessThan(hourFactor(8));
  });
  it('počasí mění počet aut', () => {
    expect(trafficTarget(8, 'rain', 30)).toBeGreaterThan(trafficTarget(8, 'clear', 30));
    expect(trafficTarget(8, 'snow', 30)).toBeLessThan(trafficTarget(8, 'clear', 30));
    expect(trafficTarget(3, 'clear', 30)).toBeLessThanOrEqual(5);
  });
});

describe('křižovatky a pruhy', () => {
  it('volí hlavně rovně, otočku jen když nic jiného nejde', () => {
    const cands = [{ turn: 0.05, weight: 1 }, { turn: 1.5, weight: 1 }, { turn: -1.5, weight: 1 }, { turn: 3.1, weight: 1 }];
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 1000; i++) counts[chooseNext(cands, i / 1000)]++;
    expect(counts[3]).toBe(0);
    expect(counts[0]).toBeGreaterThan(counts[1] * 2);
    expect(chooseNext([{ turn: 3.1, weight: 1 }], 0.5)).toBe(0);
    expect(chooseNext([], 0.5)).toBe(-1);
  });

  it('zpomalí do zatáčky', () => {
    expect(turnSpeed(0.1)).toBe(Infinity);
    expect(turnSpeed(1.4)).toBeLessThan(turnSpeed(0.7));
  });

  it('pruhy vpravo od osy: obousměrná silnice v pravé polovině, jednosměrka přes celou šířku', () => {
    expect(laneOffset(6.5, 2, false, 0)).toBeCloseTo(1.625);
    expect(laneOffset(14, 4, false, 0)).toBeGreaterThan(laneOffset(14, 4, false, 1)); // pravý krajní dál od osy
    expect(laneOffset(14, 4, false, 1)).toBeGreaterThan(0);
    expect(laneOffset(7, 2, true, 0)).toBeGreaterThan(0); // pravý pruh jednosměrky
    expect(laneOffset(7, 2, true, 1)).toBeLessThan(0);
    expect(laneOffset(4, 1, true, 0)).toBeCloseTo(0);
    expect(lanesPerDirection(4, false)).toBe(2);
    expect(lanesPerDirection(3, true)).toBe(3);
  });

  it('přednost: hlavní silnice, jinak zprava', () => {
    // jedu na sever (π), druhý jede na západ (−π/2) = přijíždí zprava → dávám přednost
    expect(mustYield(2, 2, Math.PI, -Math.PI / 2)).toBe(true);
    expect(mustYield(2, 2, Math.PI, Math.PI / 2)).toBe(false);
    expect(mustYield(2, 5, Math.PI, Math.PI / 2)).toBe(true); // vedlejší vs. hlavní
    expect(mustYield(5, 2, Math.PI, -Math.PI / 2)).toBe(false);
    expect(rankOfClass('primary_link')).toBe(rankOfClass('primary'));
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
  });
});

describe('kurýr', () => {
  it('limit a odměna rostou s délkou trasy', () => {
    expect(courierTimeLimit(500, 1500)).toBeGreaterThan(courierTimeLimit(200, 800));
    expect(courierTimeLimit(0, 1000)).toBe(Math.round((1000 / 5) * 1.25 + 60));
    expect(courierBaseReward(500, 2000)).toBeGreaterThan(courierBaseReward(500, 1000));
  });

  it('hodnocení: včas s rezervou 5 hvězd a spropitné, pozdě a s nárazy méně', () => {
    const fast = courierResult(100, 200, 500, 0);
    expect(fast).toEqual({ reward: 125, stars: 5, tip: 25, late: false });
    expect(courierResult(100, 50, 500, 0).stars).toBe(4);
    expect(courierResult(100, 200, 500, 1).stars).toBe(4);
    expect(courierResult(100, 200, 500, 5).stars).toBe(3);
    const late = courierResult(100, -90, 500, 0);
    expect(late.stars).toBe(2);
    expect(late.late).toBe(true);
    expect(late.reward).toBeLessThan(100);
    expect(courierResult(100, -1000, 500, 3).stars).toBe(1);
  });

  it('pomocné formáty', () => {
    expect(averageRating(23, 5)).toBe(4.6);
    expect(averageRating(0, 0)).toBe(0);
    expect(formatClock(185)).toBe('3:05');
    expect(formatClock(-7)).toBe('−0:07');
    for (let i = 0; i < 200; i++) {
      const n = houseNumber(i * 37.3 - 5000, i * -91.7 + 300);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(68);
    }
  });
});

describe('místo vzniku aut podle třídy silnice', () => {
  it('hlavní třída má na metr víc aut než obytná ulice, váha roste s délkou', () => {
    expect(spawnWeight('primary', 100)).toBeGreaterThan(spawnWeight('secondary', 100));
    expect(spawnWeight('secondary', 100)).toBeGreaterThan(spawnWeight('tertiary', 100));
    expect(spawnWeight('tertiary', 100)).toBeGreaterThan(3 * spawnWeight('residential', 100));
    expect(spawnWeight('residential', 100)).toBeGreaterThan(spawnWeight('living_street', 100));
    expect(spawnWeight('primary_link', 50)).toBe(spawnWeight('primary', 50));
    expect(spawnWeight('residential', 200)).toBeCloseTo(2 * spawnWeight('residential', 100));
  });
});

describe('laneEase a parkInterval', () => {
  it('laneEase drží konce a střed hladkého přechodu na 0, 1 a 0,5', () => {
    expect(laneEase(0)).toBe(0);
    expect(laneEase(1)).toBe(1);
    expect(laneEase(0.5)).toBe(0.5);
  });

  it('laneEase ve čtvrtinách dává přesné smoothstepové hodnoty 0,15625 a 0,84375', () => {
    expect(laneEase(0.25)).toBeCloseTo(0.15625, 12);
    expect(laneEase(0.75)).toBeCloseTo(0.84375, 12);
    expect(laneEase(0.1)).toBeCloseTo(0.028, 12);
    expect(laneEase(0.9)).toBeCloseTo(0.972, 12);
  });

  it('laneEase parametr mimo 0–1 ořízne a NaN šíří dál', () => {
    expect(laneEase(-1)).toBe(0);
    expect(laneEase(-0.001)).toBe(0);
    expect(laneEase(2)).toBe(1);
    expect(laneEase(1.001)).toBe(1);
    expect(laneEase(Number.NaN)).toBeNaN();
  });

  it('laneEase je rostoucí a symetrická: ease(t) + ease(1 − t) = 1', () => {
    let prev = -Infinity;
    for (let i = 0; i <= 10; i++) {
      const v = laneEase(i / 10);
      expect(v).toBeGreaterThan(prev);
      prev = v;
      expect(v + laneEase(1 - i / 10)).toBeCloseTo(1, 12);
    }
  });

  it('parkInterval roste lineárně z 45 s při r = 0 na 165 s při r = 1', () => {
    expect(parkInterval(0)).toBe(45);
    expect(parkInterval(1)).toBe(165);
    expect(parkInterval(0.5)).toBe(105);
    expect(parkInterval(0.25)).toBe(75);
  });

  it('parkInterval je lineární: střed ze čtvrtinové a tříčtvrtinové hodnoty je poloviční', () => {
    expect((parkInterval(0.25) + parkInterval(0.75)) / 2).toBe(parkInterval(0.5));
    expect(parkInterval(0.75) - parkInterval(0.25)).toBe(60);
  });
});
