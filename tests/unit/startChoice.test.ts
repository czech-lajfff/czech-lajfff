import { describe, expect, it } from 'vitest';
import { loadMobileSettings, type MobileProfile } from '../../src/core/mobileProfile';
import { defaultSettings, hasSavedSettings, isUltra, loadSettings, SETTINGS_KEY, SETTINGS_VERSION, type KeyValueStore } from '../../src/settings/Settings';
import { choiceSettings, performanceBase, shouldAskQuality } from '../../src/settings/startChoice';

const fresh = defaultSettings('ultra', 'cs');
const memStore = (init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } => ({
  data: { ...init },
  getItem: (k) => (k in init ? init[k] : null),
  setItem(k, v) { this.data[k] = v; init[k] = v; },
});
const throwingStore: KeyValueStore = {
  getItem() { throw new Error('denied'); },
  setItem() { throw new Error('denied'); },
};
const phone: MobileProfile = { quality: 'medium', fpsLimit: 30 };

const resolveStart = (
  store: KeyValueStore | null,
  { heroTrial = false, override = null, automated = false, choiceParam = false, mobile = null, recommended = 'ultra' }: {
    heroTrial?: boolean;
    override?: 'low' | 'medium' | 'high' | 'ultra' | null;
    automated?: boolean;
    choiceParam?: boolean;
    mobile?: MobileProfile | null;
    recommended?: 'low' | 'medium' | 'high' | 'ultra';
  } = {},
) => {
  const loaded = mobile ? loadMobileSettings(store, mobile, override, 'cs') : loadSettings(store, 'ultra', override, 'cs');
  const ask = shouldAskQuality({ heroTrial, override, automated, choiceParam, hasSavedSettings: hasSavedSettings(store) });
  const settings = ask ? choiceSettings(loaded, 'performance', performanceBase(mobile?.quality ?? recommended), false) : loaded;
  return { ask, settings };
};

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

  it('nový návštěvník i postup bez nastavení dostanou stejný výběr se základem Výkon (ne Ultra)', () => {
    for (const init of [{} as Record<string, string>, { 'prague-life-save': JSON.stringify({ v: 1, money: 500 }) }]) {
      const desk = resolveStart(memStore(init));
      expect(desk.ask).toBe(true);
      expect(desk.settings).toMatchObject({ quality: 'high', autoQuality: true, qualityChosen: false });
      expect(isUltra(desk.settings)).toBe(false);

      const mob = resolveStart(memStore(init), { mobile: phone, recommended: 'medium' });
      expect(mob.ask).toBe(true);
      expect(mob.settings).toMatchObject({ quality: 'medium', autoQuality: true, qualityChosen: false, autoResolution: true, fpsLimit: 30 });
      expect(isUltra(mob.settings)).toBe(false);
    }
  });

  it('uložené nastavení včetně vlastní Ultry zůstává beze změny a neptá se znovu', () => {
    const ultra = JSON.stringify({ ...defaultSettings('ultra', 'cs'), qualityChosen: true });
    const oldUltra = JSON.stringify({ v: 1, quality: 'ultra' });
    for (const raw of [ultra, oldUltra]) {
      const desk = resolveStart(memStore({ [SETTINGS_KEY]: raw }));
      expect(desk.ask).toBe(false);
      expect(desk.settings.quality).toBe('ultra');
      expect(desk.settings.qualityChosen).toBe(true);

      const mob = resolveStart(memStore({ [SETTINGS_KEY]: raw }), { mobile: phone, recommended: 'medium' });
      expect(mob.ask).toBe(false);
      expect(mob.settings.quality).toBe('ultra');
      expect(mob.settings.qualityChosen).toBe(true);
    }
  });

  it('poškozené nebo neúplné nastavení na počítači i telefonu vyvolá volbu místo tichého pádu do Ultry', () => {
    const badValues = [
      '',
      '{nope',
      'null',
      '[]',
      '123',
      '{}',
      JSON.stringify({ v: SETTINGS_VERSION, language: 'cs' }),
      JSON.stringify({ v: SETTINGS_VERSION, quality: 'broken' }),
      JSON.stringify({ v: SETTINGS_VERSION + 1, quality: 'high' }),
      JSON.stringify({ v: -1, quality: 'high' }),
    ];
    for (const raw of badValues) {
      const deskStore = memStore({ [SETTINGS_KEY]: raw });
      const desk = resolveStart(deskStore);
      expect(desk.ask, `desktop raw=${raw}`).toBe(true);
      expect(isUltra(desk.settings), `desktop ultra raw=${raw}`).toBe(false);
      expect(desk.settings.autoQuality).toBe(true);
      expect(deskStore.data[SETTINGS_KEY]).toBe(raw);

      const mobStore = memStore({ [SETTINGS_KEY]: raw });
      const mob = resolveStart(mobStore, { mobile: phone, recommended: 'medium' });
      expect(mob.ask, `mobile raw=${raw}`).toBe(true);
      expect(mob.settings).toMatchObject({ quality: 'medium', autoQuality: true, autoResolution: true, fpsLimit: 30 });
      expect(isUltra(mob.settings)).toBe(false);
      expect(mobStore.data[SETTINGS_KEY]).toBe(raw);
    }
    expect(resolveStart(throwingStore).ask).toBe(true);
    expect(resolveStart(throwingStore, { mobile: phone }).ask).toBe(true);
    expect(resolveStart(null).ask).toBe(true);
  });

  it('?quality=, heroTrial a automatické testy bez ?choice=1 zůstávají beze změny', () => {
    expect(resolveStart(memStore(), { override: 'low' })).toMatchObject({ ask: false, settings: { quality: 'low' } });
    expect(resolveStart(memStore(), { heroTrial: true }).ask).toBe(false);
    expect(resolveStart(memStore(), { automated: true }).ask).toBe(false);
    expect(resolveStart(memStore({ 'prague-life-save': '{}' }), { automated: true }).ask).toBe(false);
    expect(resolveStart(memStore({ 'prague-life-save': '{}' }), { automated: true, choiceParam: true }).ask).toBe(true);
  });
});
