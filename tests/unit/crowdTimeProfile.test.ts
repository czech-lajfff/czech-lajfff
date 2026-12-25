import { describe, expect, it } from 'vitest';
import { crowdTimeMultiplier } from '../../src/city/crowdTimeProfile';
import { pedTarget } from '../../src/city/pedLogic';
import { publicHoliday } from '../../src/attractions/calendar';
import { GameTime } from '../../src/core/GameTime';
import { toLocal } from '../../src/geo/proj';

const office = toLocal(50.04898, 14.45639);
const residential = toLocal(50.06748, 14.45332);
const park = toLocal(50.10626, 14.41457);

describe('denní rytmus chodců v pilotních lokalitách', () => {
  it('pracuje s hodinami v Praze a odlišuje poměr dne a večera', () => {
    let now = Date.UTC(2026, 11, 10, 12);
    const time = new GameTime(undefined, () => now);
    const sizes = () => [office, residential, park].map(([x, z]) =>
      pedTarget(180 * crowdTimeMultiplier(x, z, time.hours, time.today.wd), time.hours, 1, 1));
    expect(time.hours).toBe(13);
    const noon = sizes();
    now = Date.UTC(2026, 11, 10, 19);
    time.update(0);
    expect(time.hours).toBe(20);
    const evening = sizes();
    const [officeRatio, residentialRatio, parkRatio] = evening.map((n, i) => n / noon[i]);
    expect(officeRatio).toBeLessThan(parkRatio);
    expect(parkRatio).toBeLessThan(residentialRatio);
    expect(residentialRatio).toBeLessThan(1);
  });

  it('tlumí kancelářské poledne o víkendu a používá společný strop', () => {
    expect(crowdTimeMultiplier(...office, 13, 6)).toBeCloseTo(0.72);
    expect(crowdTimeMultiplier(...office, 13, 0)).toBeCloseTo(0.72);
    expect(crowdTimeMultiplier(...office, 13, 4)).toBe(1);
    expect(crowdTimeMultiplier(...park, 13, 6)).toBe(crowdTimeMultiplier(...park, 13, 4));
    for (const [x, z] of [office, residential, park]) {
      for (let hour = 0; hour < 24; hour += 0.25) {
        expect(pedTarget(180 * crowdTimeMultiplier(x, z, hour, 4), hour, 1, 1)).toBeLessThanOrEqual(180);
      }
    }
  });

  it('český státní svátek ve všední den tlumí kancelářskou lokalitu jako víkend', () => {
    expect(new Date(Date.UTC(2026, 4, 1)).getUTCDay()).toBe(5); // pátek 1. května 2026
    expect(publicHoliday({ y: 2026, m: 5, d: 1 })).toBe(true);
    expect(publicHoliday({ y: 2026, m: 5, d: 15 })).toBe(false);
    expect(crowdTimeMultiplier(...office, 13, 5, true)).toBeCloseTo(0.72);
    expect(crowdTimeMultiplier(...office, 13, 5, true)).toBeCloseTo(crowdTimeMultiplier(...office, 13, 6, false));
    expect(crowdTimeMultiplier(...office, 13, 5, false)).toBe(1);
    expect(crowdTimeMultiplier(...office, 20, 5, true)).toBeCloseTo(0.46 * 0.72);
  });

  it('plynule přechází do původního rytmu v prostoru i přes půlnoc', () => {
    const [x, z] = office;
    expect(crowdTimeMultiplier(x + 120, z, 20, 4)).toBeCloseTo(0.46);
    expect(crowdTimeMultiplier(x + 210, z, 20, 4)).toBeCloseTo(0.73);
    expect(crowdTimeMultiplier(x + 300, z, 20, 4)).toBe(1);
    expect(crowdTimeMultiplier(0, 0, 20, 4)).toBe(1);
    expect(crowdTimeMultiplier(x, z, 18, 4)).toBeCloseTo(0.73);
    expect(crowdTimeMultiplier(x, z, 24, 4)).toBeCloseTo(crowdTimeMultiplier(x, z, 0, 4));
    expect(crowdTimeMultiplier(x, z, 23.999, 4)).toBeCloseTo(crowdTimeMultiplier(x, z, 0, 4));
  });
});
