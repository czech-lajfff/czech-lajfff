import { expect, it } from 'vitest';
import { marathonDate, marathonEventOn, marathonRoadClosed } from '../../src/attractions/calendar';
import { MARATHON_OFFICIAL_KM, marathonPaceMinPerKm, marathonRunnerKmAt, marathonRunnerMinute, marathonRunnerPercentileAt } from '../../src/attractions/marathonLogic';

it('známé ročníky maratonu mají přesné datum, budoucí termíny jsou označené jako odhad', () => {
  expect(marathonDate(2026)).toEqual({ day: { y: 2026, m: 5, d: 3 }, estimated: false });
  expect(marathonDate(2027)).toEqual({ day: { y: 2027, m: 5, d: 2 }, estimated: false });
  expect(marathonDate(2028)).toEqual({ day: { y: 2028, m: 5, d: 7 }, estimated: true });
});

it('závodní koridor se uzavírá jen v den maratonu a po etapách podle odhadovaných průběhů', () => {
  const race = { y: 2026, m: 5, d: 3 };
  expect(marathonEventOn(race, 7.49)).toBe(false);
  expect(marathonEventOn(race, 7.5)).toBe(true);
  expect(marathonEventOn({ y: 2026, m: 5, d: 4 }, 9)).toBe(false);
  expect(marathonRoadClosed(race, 7.75, 0)).toBe(false);
  expect(marathonRoadClosed(race, 7 + 50 / 60, 0)).toBe(true);
  expect(marathonRoadClosed(race, 8 + 3 / 60, 1)).toBe(true);
  expect(marathonRoadClosed(race, 9.2, 20)).toBe(true);
  expect(marathonRoadClosed(race, 15.2, 42.195)).toBe(false);
  expect(marathonRoadClosed({ y: 2026, m: 5, d: 4 }, 9, 20)).toBe(false);
});

it('běžci postupují vlastním stálým tempem od startu do cíle', () => {
  expect(marathonRunnerMinute(0, 0)).toBe(8 * 60);
  expect(marathonRunnerMinute(0, 1)).toBe(8 * 60 + 15);
  expect(marathonRunnerMinute(10, 0)).toBe(8 * 60 + 30);
  expect(marathonRunnerMinute(10, 1)).toBeCloseTo(9 * 60 + 51, 6);
  expect(marathonRunnerMinute(MARATHON_OFFICIAL_KM, 0)).toBeCloseTo(10 * 60 + 6.6, 1);
  expect(marathonRunnerMinute(MARATHON_OFFICIAL_KM, 1)).toBeCloseTo(15 * 60, 0);
  expect(marathonPaceMinPerKm(21, 0)).toBeCloseTo(3, 6);
  expect(marathonPaceMinPerKm(MARATHON_OFFICIAL_KM, 1)).toBeCloseTo(9.6, 6);
  expect(marathonRunnerKmAt(7 * 60 + 59, 0)).toBeNull();
  expect(marathonRunnerKmAt(8 * 60 + 3, 0)).toBeCloseTo(1, 3);
  expect(marathonRunnerKmAt(8 * 60 + 14, 1)).toBeNull();
  expect(marathonRunnerKmAt(15 * 60 + 1, 1)).toBeNull();
  const atNine = marathonRunnerKmAt(9 * 60, 0.5)!;
  const aMinuteLater = marathonRunnerKmAt(9 * 60 + 1, 0.5)!;
  expect(aMinuteLater).toBeGreaterThan(atNine);
  expect(marathonRunnerPercentileAt(atNine, 9 * 60)).toBeCloseTo(0.5, 4);
});

it('silnice je zavřená vždy, když po ní běží první až poslední běžec, a událost trvá až do uvolnění cíle', () => {
  const race = { y: 2026, m: 5, d: 3 };
  for (let km = 0; km <= MARATHON_OFFICIAL_KM; km += 0.5) {
    const first = marathonRunnerMinute(km, 0), last = marathonRunnerMinute(km, 1);
    for (const p of [0, 0.25, 0.5, 0.75, 1]) expect(marathonRoadClosed(race, marathonRunnerMinute(km, p) / 60, km), `km ${km}, ${p}`).toBe(true);
    expect(marathonRoadClosed(race, (first - 9.9) / 60, km)).toBe(true);
    expect(marathonRoadClosed(race, (first - 10.1) / 60, km)).toBe(false);
    expect(marathonRoadClosed(race, (last + 4.9) / 60, km)).toBe(true);
    expect(marathonRoadClosed(race, (last + 5.1) / 60, km)).toBe(false);
  }
  expect(marathonEventOn(race, (marathonRunnerMinute(MARATHON_OFFICIAL_KM, 1) + 5) / 60)).toBe(true);
});
