import { describe, expect, it } from 'vitest';
import { basketOpen, basketShare, courierDemand, courierPreparationSeconds, courierOfferSeed, type CourierDemandWeather } from '../../src/activities/courierLogic';

const dry: CourierDemandWeather = { enabled: true, rain: 0, snow: 0, temp: 12 };

describe('poptávka kurýra', () => {
  it('má polední a večerní špičku a v noci méně nabídek', () => {
    const lunch = courierDemand(12, 1, dry, 77, 20_000),
      dinner = courierDemand(19, 1, dry, 77, 20_000),
      night = courierDemand(3, 1, dry, 77, 20_000);
    expect(lunch.intensity).toBeGreaterThan(night.intensity);
    expect(dinner.intensity).toBeGreaterThan(night.intensity);
    expect(lunch.offers).toBeGreaterThan(night.offers);
    expect(night.level).toBe('quiet');
    expect(lunch.level).toBe('busy');
  });

  it('pátek a sobota jsou jen mírně silnější než pondělí', () => {
    const monday = courierDemand(12, 1, dry, 77, 20_000),
      friday = courierDemand(12, 5, dry, 77, 20_004),
      saturday = courierDemand(12, 6, dry, 77, 20_005);
    expect(friday.intensity).toBeGreaterThan(monday.intensity);
    expect(saturday.intensity).toBeGreaterThan(monday.intensity);
    expect(friday.intensity / monday.intensity).toBeLessThan(1.12);
  });

  it('déšť a mráz zvyšují četnost, ne cenu nabídky', () => {
    const baseline = courierDemand(10, 3, dry, 91, 20_001),
      rain = courierDemand(10, 3, { ...dry, rain: 1 }, 91, 20_001),
      frost = courierDemand(10, 3, { ...dry, temp: -2 }, 91, 20_001),
      snow = courierDemand(10, 3, { ...dry, snow: 1, temp: -2 }, 91, 20_001);
    expect(rain.intensity).toBeGreaterThan(baseline.intensity);
    expect(frost.intensity).toBeGreaterThan(baseline.intensity);
    expect(snow.intensity).toBeGreaterThan(frost.intensity);
    expect(rain.offers).toBeGreaterThanOrEqual(baseline.offers);
    expect(frost.offers).toBeGreaterThanOrEqual(baseline.offers);
    expect(courierDemand(10, 3, { enabled: false, rain: 1, snow: 1, temp: -8 }, 91, 20_001)).toEqual(baseline);
  });

  it('je reprodukovatelná pro stejné pražské datum a semínko', () => {
    const input = [12, 6, { enabled: true, rain: 0.7, snow: 0.2, temp: -1 }, 12345, 20_005] as const;
    expect(courierDemand(...input)).toEqual(courierDemand(...input));
    expect(Number.isInteger(courierDemand(...input).offers)).toBe(true);
  });

  it('odvozuje nabídku ze stabilního semenného klíče času, místa a počasí', () => {
    const weather = { enabled: true, rain: 0.5, snow: 0, temp: -1 };
    const seed = courierOfferSeed(123, 29_800_000, 5, -6, 340, weather, false);
    expect(courierOfferSeed(123, 29_800_000, 5, -6, 340, weather, false)).toBe(seed);
    expect(courierOfferSeed(123, 29_800_001, 5, -6, 340, weather, false)).not.toBe(seed);
    expect(courierOfferSeed(123, 29_800_000, 5, -6, 340, { ...weather, rain: 0 }, false)).not.toBe(seed);
    expect(courierOfferSeed(123, 29_800_000, 5, -6, 340, weather, true)).not.toBe(seed);
  });
});

it('malé nákupy se vozí přes den a v jídelní špičce ustoupí jídlu', () => {
  expect([6, 7, 20, 21].map(basketOpen)).toEqual([false, true, true, false]);
  expect(basketShare(0.9)).toBeLessThan(basketShare(0.2));
  expect(courierPreparationSeconds('shop', 1, true)).toBe(480);
});
