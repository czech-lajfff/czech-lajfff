import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { Polyline } from '../../src/core/util';
import { offsetPolyline } from '../../src/transit/trackGeom';
import { buildHistoric41Line } from '../../src/transit/historicTramRoute';
import {
  HISTORIC_41_RUN_SECONDS, HISTORIC_41_STOPS, line41Day, line41DayForMode, line41DeparturePrecision,
  line41Departures, line41DeparturesAtStop, line41Position, line41TripAt, line41WinterBreak,
} from '../../src/transit/historicTramSchedule';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const data = JSON.parse(readFileSync(path.join(ROOT, 'public/data/transit.json'), 'utf8')) as TransitData;
const day = (y: number, m: number, d: number) => ({ y, m, d, wd: new Date(y, m - 1, d).getDay() });

function currentTramLines() {
  return data.routes.filter(route => route.mode === 'tram').flatMap(route => route.variants.map(variant => {
    const poly = new Polyline(variant.shape);
    const track = new Polyline(offsetPolyline(variant.shape, 1.6));
    return { route, variant, poly, track, stopS: variant.stops.map(stop => track.project(stop.x, stop.z).s) };
  }));
}

describe('historická linka 41', () => {
  it('zachovává doložený rok 2026 a odvozuje modelové sezóny 2027 a 2028', () => {
    expect(line41Day(day(2026, 3, 27))).toBe('offSeason');
    expect(line41Day(day(2026, 3, 28))).toBe('service');
    expect(line41Day(day(2026, 4, 3))).toBe('service'); // Velký pátek
    expect(line41Day(day(2026, 9, 5))).toBe('service');
    expect(line41Day(day(2026, 9, 7))).toBe('noService');
    expect(line41Day(day(2026, 11, 17))).toBe('service');
    expect(line41Day(day(2026, 11, 18))).toBe('offSeason');
    expect(line41Day(day(2026, 12, 18))).toBe('offSeason');

    expect(line41Day(day(2027, 3, 26))).toBe('offSeason');
    expect(line41Day(day(2027, 3, 27))).toBe('modelSchedule'); // první den: poslední sobota v březnu
    expect(line41Day(day(2027, 11, 17))).toBe('modelSchedule'); // poslední den: státní svátek
    expect(line41Day(day(2028, 3, 24))).toBe('offSeason');
    expect(line41Day(day(2028, 3, 25))).toBe('modelSchedule');
    expect(line41Day(day(2028, 11, 17))).toBe('modelSchedule');
    expect(line41Day(day(2027, 3, 29))).toBe('modelSchedule'); // Velikonoční pondělí
    expect(line41Day(day(2027, 4, 6))).toBe('noService'); // všední den
    expect(line41Day(day(2027, 12, 18))).toBe('offSeason'); // zimní přestávka se opakuje
    expect(line41WinterBreak(day(2026, 12, 18))).toBe(true);
    expect(line41WinterBreak(day(2027, 12, 18))).toBe(true);
    expect(line41WinterBreak(day(2028, 3, 24))).toBe(true);
    expect(line41Day(day(2025, 4, 5))).toBe('unpublished');
  });

  it('v modelové sezoně používá poslední zveřejněné odjezdy a v herním režimu nabízí víkend i mimo sezonu', () => {
    const modeled = day(2027, 4, 3);
    expect(line41DeparturePrecision(modeled)).toBe('modelled');
    expect(line41Departures(modeled)).toEqual([630, 720, 810, 900, 990]);
    expect(line41DeparturesAtStop(modeled, 10 * 3600, 1)).toEqual([10 * 3600 + 32 * 60, 12 * 3600 + 2 * 60, 13 * 3600 + 32 * 60]);
    expect(line41DayForMode(day(2027, 12, 18), true)).toBe('offSeason');
    expect(line41DayForMode(day(2027, 12, 18), false)).toBe('modelSchedule');
    expect(line41DayForMode(day(2028, 12, 25), true)).toBe('offSeason');
    expect(line41DayForMode(day(2028, 12, 25), false)).toBe('modelSchedule'); // svátek jako neděle i mimo sezónu
    expect(line41DayForMode(day(2028, 12, 27), false)).toBe('offSeason'); // běžná středa mimo sezónu
    expect(line41Departures(day(2027, 12, 18), false)).toEqual([630, 720, 810, 900, 990]);
    expect(line41TripAt(day(2027, 12, 18), 10 * 3600 + 30 * 60, false)).toEqual({ departure: 10 * 3600 + 30 * 60, elapsed: 0 });
  });

  it('používá přibližný jarní rozpis jen tam, kde přesné minuty nebyly zveřejněny', () => {
    expect(line41DeparturePrecision(day(2026, 6, 6))).toBe('approximate');
    expect(line41Departures(day(2026, 6, 6))).toEqual([600, 690, 780, 870, 960]);
    expect(line41DeparturePrecision(day(2026, 9, 5))).toBe('published');
    expect(line41Departures(day(2026, 9, 5))).toEqual([630, 720, 810, 900, 990]);
    expect(line41DeparturesAtStop(day(2026, 9, 5), 10 * 3600, 1)).toEqual([10 * 3600 + 32 * 60, 12 * 3600 + 2 * 60, 13 * 3600 + 32 * 60]);
    expect(line41DeparturesAtStop(day(2026, 6, 6), 10 * 3600, 1)).toEqual([]);
    expect(line41Departures(day(2026, 12, 18))).toEqual([]);
  });

  it('ukazuje jen jízdu v jízdním řádu a polohu odvozuje od času zastávek', () => {
    const saturday = day(2026, 9, 5);
    expect(line41TripAt(saturday, 10 * 3600 + 29 * 60 + 59)).toBeNull();
    expect(line41TripAt(saturday, 10 * 3600 + 30 * 60)).toEqual({ departure: 10 * 3600 + 30 * 60, elapsed: 0 });
    expect(line41TripAt(day(2026, 12, 18), 10 * 3600 + 30 * 60)).toBeNull();
    expect(line41TripAt(saturday, 10 * 3600 + 30 * 60 + HISTORIC_41_RUN_SECONDS)).toBeNull();

    const stopS = HISTORIC_41_STOPS.map((_, i) => i * 300);
    expect(line41Position(stopS, 0)).toMatchObject({ s: 0, stoppedAt: 0, next: 1, dwell: 5 });
    expect(line41Position(stopS, 5)).toMatchObject({ s: 0, stoppedAt: -1, next: 1, dwell: 0 });
    expect(line41Position(stopS, 120)).toMatchObject({ s: 300, stoppedAt: 1, next: 2, dwell: 5 });
    expect(line41Position(stopS, 125)).toMatchObject({ s: 300, stoppedAt: -1, next: 2, dwell: 0 });
    expect(line41Position(stopS, HISTORIC_41_RUN_SECONDS)).toBeNull();
  });

  it('skládá všechny zastávky na již existujících kolejích a na doložených OSM spojkách', () => {
    const line = buildHistoric41Line(currentTramLines());
    expect(line.route.short).toBe('41');
    expect(line.historic).toBe(true);
    expect(line.variant.stops.map(stop => stop.name)).toEqual(HISTORIC_41_STOPS.map(stop => stop.name));
    expect(line.stopS).toHaveLength(HISTORIC_41_STOPS.length);
    expect(line.stopS[0]).toBeGreaterThan(16); // místo pro obě délky soupravy za první zastávkou
    expect(line.stopS.at(-1)).toBeCloseTo(line.track.length, 6);
    for (let i = 1; i < line.stopS.length; i++) expect(line.stopS[i]).toBeGreaterThan(line.stopS[i - 1]);
    expect(line.track.length).toBeGreaterThan(13_000);
    expect(line.track.length).toBeLessThan(16_000);

    const maxScheduledSpeed = line.stopS.slice(1).reduce((max, s, i) => {
      const minutes = HISTORIC_41_STOPS[i + 1].runMinute - HISTORIC_41_STOPS[i].runMinute;
      const movementSeconds = minutes * 60 - 5;
      return Math.max(max, (s - line.stopS[i]) / movementSeconds);
    }, 0);
    expect(maxScheduledSpeed).toBeLessThan(12);
  });
});
