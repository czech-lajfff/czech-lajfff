import { describe, expect, it } from 'vitest';
import { Weather, type WeatherSave } from '../../src/city/Weather';
import { WEATHER_TYPES } from '../../src/city/weatherModel';

const H = 20793 * 24 + 8;
const type = (t: (typeof WEATHER_TYPES)[number]) => WEATHER_TYPES.indexOf(t);
/** počasí uložené v hodině H a načtené o `after` hodin později (month 0–11) */
const resume = (save: Omit<WeatherSave, 'seed'>, after: number, month: number) => {
  const w = new Weather(() => month, 1);
  w.restore({ seed: 7, ...save }, H + after, H);
  return w;
};

describe('počasí po načtení hry', () => {
  it('scénář počasí božské relace vydrží skok kalendáře a jde vrátit k modelu', () => {
    const w = new Weather(() => 6, 1);
    w.snap(H);
    w.setScenario('snow', H);
    expect(w.scenarioType).toBe('snow');
    expect(w.p.snow).toBe(1);
    expect(w.snowCover).toBeGreaterThanOrEqual(0.4);
    w.jumpCalendar(H + 48, null);
    expect(w.scenarioType).toBe('snow');
    w.setScenario(null, H + 48);
    expect(w.scenarioType).toBeNull();
    expect(w.p.snow).not.toBe(1);
    expect(w.snowHistory(true)).toHaveLength(0);
  });

  it('náhled počasí ve fotorežimu nezruší scénář božské relace', () => {
    const w = new Weather(() => 6, 1);
    w.snap(H);
    w.setScenario('rain', H);
    w.withPhotoPreview('snow', () => expect(w.kind).toBe('snow'));
    expect(w.scenarioType).toBe('rain');
    expect(w.kind).toBe('rain');
  });

  it('silnice mezi uložením a načtením uschla', () => {
    const save = { segs: [H - 2, type('clear'), 0, H + 40, type('clear'), 0], wet: 0.9, snowCover: 0 };
    expect(resume(save, 0, 6).wet).toBeCloseTo(0.9);
    const hour = resume(save, 1, 6).wet;
    expect(hour).toBeLessThan(0.9);
    expect(hour).toBeGreaterThan(0.4);
    expect(resume(save, 10, 6).wet).toBe(0);
  });

  it('sníh v mrazu přibyl, v létě roztál', () => {
    const snow = { segs: [H - 2, type('snow'), -8, H + 40, type('snow'), -8], wet: 0, snowCover: 0.1 };
    expect(resume(snow, 2, 0).snowCover).toBeGreaterThan(0.4);
    const clear = { segs: [H - 2, type('clear'), 0, H + 40, type('clear'), 0], wet: 0, snowCover: 0.5 };
    expect(resume(clear, 6, 6).snowCover).toBe(0);
  });

  it('save z doby zrychlených hodin nebo po delší době začne nové počasí', () => {
    const w = new Weather(() => 6, 1);
    w.restore({ seed: 7, segs: [5, type('rain'), 0, 12, type('rain'), 0], wet: 1, snowCover: 1 }, H, 10);
    expect(w.serialize().segs[0]).toBeGreaterThan(H - 48);
    expect(w.snowCover).toBe(0);
  });
});
