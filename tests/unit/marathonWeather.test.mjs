import { expect, it } from 'vitest';
import { Weather } from '../../src/city/Weather';
import { marathonWeather } from '../dev/lib/marathon-weather.mjs';

it('snímky maratonu začínají za sucha a jasno vydrží přepočet data', () => {
  const weather = new Weather(() => 4, 1);
  const absHour = 20576 * 24 + 8;
  weather.snap(absHour);
  weather.setScenario('snow', absHour);
  weather.setScenario('rain', absHour);
  expect(weather.wet).toBeGreaterThan(0);
  expect(weather.snowCover).toBeGreaterThan(0);
  marathonWeather({ weather, absHour });
  expect(weather.wet).toBe(0);
  expect(weather.snowCover).toBe(0);
  weather.jumpCalendar(absHour + 3.5, null);
  expect(weather.kind).toBe('clear');
  expect(weather.p.rain).toBe(0);
  expect(weather.p.snow).toBe(0);
});
