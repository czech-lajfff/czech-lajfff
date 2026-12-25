import { expect, it } from 'vitest';
import { TaxiMeter, estimateFare, taxiRating, taxiDemandFactor, taxiQueueHeadway, taxiQueueWaitSeconds } from './taxiMeter';

it('nástupné, kilometr a minuta čekání bez dvojí sazby', () => {
  const meter = new TaxiMeter();
  expect(meter.fare).toBe(70);
  meter.sample(60, 1000, 16);
  expect(meter.fare).toBe(estimateFare(1000));
  meter.sample(60, 0, 0);
  expect(taxiRating(meter, 1000, false).pay).toBe(119);
  expect([meter.fare, meter.wait]).toEqual([119, 60]);
});

it('čas, zajížďka, prudké brzdění a náraz ovlivní spropitné', () => {
  const m = new TaxiMeter();
  m.sample(60, 1000, 16);
  expect(taxiRating(m, 1000, false)).toEqual({ pay: 112, stars: 5, tip: 17 });
  expect(taxiRating(m, 500, true).stars).toBe(3);
  m.sample(0.1, 0.3, 3);
  expect(taxiRating(m, 500, true)).toEqual({ pay: 105, stars: 1, tip: 0 });
});

it('čekání ani zajížďka nezvýší výplatu nad strop zakázky', () => {
  for (const metres of [0, 100000]) {
    const m = new TaxiMeter();
    m.sample(metres ? 3600 : 86400, metres, metres ? 28 : 0);
    expect(m.fare).toBeGreaterThan(126);
    expect(taxiRating(m, 1000, false).pay).toBe(126);
  }
});

it('poptávka na stanovišti se mění podle profilu místa a pražské hodiny', () => {
  expect(taxiDemandFactor('tourist', 13)).toBeGreaterThan(taxiDemandFactor('tourist', 2));
  expect(taxiDemandFactor('rail', 8)).toBeGreaterThan(taxiDemandFactor('rail', 13));
  expect(taxiDemandFactor('local', 8)).toBeGreaterThan(taxiDemandFactor('local', 13));
  expect(taxiDemandFactor('tourist', 25)).toBe(taxiDemandFactor('tourist', 1));
});

it('čekání roste s počtem aut vpředu a klesá s poptávkou', () => {
  const solo = taxiQueueWaitSeconds(10, 'rail', 8, 0);
  const queued = taxiQueueWaitSeconds(10, 'rail', 8, 2);
  const quietRank = taxiQueueWaitSeconds(3, 'local', 13, 0);
  expect(queued).toBeGreaterThan(solo);
  expect(taxiQueueHeadway(10, 'rail', 8)).toBeLessThan(taxiQueueHeadway(3, 'local', 13));
  expect(solo).toBeGreaterThan(0);
  expect(quietRank).toBeLessThanOrEqual(900 * 0.5);
});
