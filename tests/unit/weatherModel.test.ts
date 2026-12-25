import { describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import {
  CLIMATE_TEMP, pondIce, temperatureAt, WEATHER_PARAMS, WEATHER_TYPES, weatherLabel, type WeatherKind,
} from '../../src/city/weatherModel';

const KINDS: WeatherKind[] = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'wind', 'partly', 'overcast', 'drizzle', 'sleet', 'thunder'];

describe('weatherModel popisky a klimatologie', () => {
  it('weatherLabel vrátí pro každý druh lokalizovaný název, všechen různý a žádný není samotný klíč', () => {
    const labels = KINDS.map(k => weatherLabel(k));
    KINDS.forEach((kind, i) => {
      expect(labels[i]).toBe(t(`weather.${kind}`));
      expect(labels[i]).not.toBe(`weather.${kind}`);
      expect(labels[i].length).toBeGreaterThan(0);
    });
    expect(new Set(labels).size).toBe(KINDS.length);
  });

  it('CLIMATE_TEMP má 12 měsíců, denní maximum vždy nad minimem a známé lednové a červencové hodnoty', () => {
    expect(CLIMATE_TEMP).toHaveLength(12);
    for (const [hi, lo] of CLIMATE_TEMP) expect(hi).toBeGreaterThan(lo);
    expect(CLIMATE_TEMP[0]).toEqual([2, -3]);
    expect(CLIMATE_TEMP[6]).toEqual([25, 14]);
    const mean = (i: number) => (CLIMATE_TEMP[i][0] + CLIMATE_TEMP[i][1]) / 2;
    expect(mean(6)).toBeGreaterThan(mean(0));
    expect(mean(0)).toBeLessThan(2);
  });

  it('WEATHER_PARAMS má pro všech šest typů všechny složky v rozsahu 0–1', () => {
    expect(Object.keys(WEATHER_PARAMS).sort()).toEqual([...WEATHER_TYPES].sort());
    for (const type of WEATHER_TYPES) {
      const p = WEATHER_PARAMS[type];
      for (const v of [p.cloud, p.fog, p.rain, p.snow, p.wind]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('WEATHER_PARAMS drží extrémy: déšť neprší ve sněhu, sníh v dešti a vítr fouká jen ve větru', () => {
    expect(WEATHER_PARAMS.clear.cloud).toBeLessThan(0.2);
    expect(WEATHER_PARAMS.clear.rain).toBe(0);
    expect(WEATHER_PARAMS.fog.fog).toBe(0.9);
    expect(WEATHER_PARAMS.fog.fog).toBeGreaterThan(WEATHER_PARAMS.cloudy.fog);
    expect(WEATHER_PARAMS.rain).toMatchObject({ cloud: 1, rain: 1, snow: 0 });
    expect(WEATHER_PARAMS.snow).toMatchObject({ cloud: 0.95, rain: 0, snow: 1 });
    expect(WEATHER_PARAMS.wind.wind).toBe(1);
    expect(WEATHER_PARAMS.wind.rain).toBe(0);
  });

  it('temperatureAt v 15 hodin při jasnu dosáhne denního maxima a v noci minima z CLIMATE_TEMP', () => {
    // Leden: max 2 °C ve 3 odpoledne bez oblačnosti.
    expect(temperatureAt(0, 15, 0, 0)).toBeCloseTo(2, 10);
    // Minimum kolem 3:00 (proti fázi maxima) při plné oblačnosti tlumí amplitudu na 45 %.
    const night = temperatureAt(0, 3, 1, 0);
    expect(night).toBeLessThan(-0.5);
    expect(night).toBeGreaterThan(-3);
    // Červenec odpoledne při jasnu dává červencové maximum 25 °C.
    expect(temperatureAt(6, 15, 0, 0)).toBeCloseTo(25, 10);
  });
});

it('nádrž zamrzá jen v mrazu nebo pod ležícím sněhem', () => {
  expect(pondIce(8, 0)).toBe(0);
  expect(pondIce(-1, 0)).toBe(0);
  expect(pondIce(-3, 0)).toBeCloseTo(0.5);
  expect(pondIce(-12, 0)).toBe(1);
  expect(pondIce(1, 0.4)).toBe(1);
});
