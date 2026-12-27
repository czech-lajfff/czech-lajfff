import { describe, expect, it } from 'vitest';
import { defaultSettings, isUltra } from '../../src/settings/Settings';
import { choiceSettings, performanceBase } from '../../src/settings/startChoice';

const fresh = defaultSettings('ultra', 'cs');

describe('volba grafiky při prvním spuštění', () => {
  it('Výkon zapne Auto a nikdy nestojí na Ultra, aby se data Ultra nestahovala', () => {
    for (const recommended of ['low', 'medium', 'high', 'ultra'] as const) {
      const s = choiceSettings(fresh, 'performance', performanceBase(recommended), true);
      expect(s.autoQuality).toBe(true);
      expect(isUltra(s)).toBe(false);
    }
  });
  it('Vysoká a Ultra jsou bez Auta', () => {
    expect(choiceSettings(fresh, 'high', 'low', true)).toMatchObject({ quality: 'high', autoQuality: false, qualityChosen: true });
    expect(choiceSettings(fresh, 'ultra', 'low', true)).toMatchObject({ quality: 'ultra', autoQuality: false, qualityChosen: true });
  });
  it('automatické rozlišení telefonu zůstane', () => {
    expect(choiceSettings({ ...fresh, autoResolution: true }, 'high', 'medium', true).autoResolution).toBe(true);
  });
});
