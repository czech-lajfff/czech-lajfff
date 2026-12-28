import { describe, expect, it } from 'vitest';
import { applyPreset, defaultSettings, graphicsOf, loadSettings, saveSettings, type KeyValueStore, type Quality, type Settings } from '../../src/settings/Settings';
import { UltraMode } from '../../src/render/ultraMode';
import { guardedLevel, isTemporary, levelReady, lowerAfterFailure, saferLevel, settingsToSave, START_KEY, START_PROOF_MS, StartGuard, unsavedLowering } from '../../src/settings/startGuard';
import { choiceSettings } from '../../src/settings/startChoice';

const memStore = (value = ''): KeyValueStore => {
  const data: Record<string, string> = { [START_KEY]: value };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};
const failure = (store: KeyValueStore) => new StartGuard(store).previousFailure()?.level ?? null;

describe('pojistka startu', () => {
  it('nedokončený start (zabitá karta) se pozná při dalším spuštění', () => {
    const store = memStore();
    expect(failure(store)).toBeNull();
    new StartGuard(store).begin('ultra');
    expect(failure(store)).toBe('ultra');
  });
  it('po deseti sekundách běhu je úroveň ověřená', () => {
    const store = memStore(), g = new StartGuard(store);
    g.begin('ultra');
    g.frame(60_000); // jeden dlouhý snímek nic nedokazuje
    expect(failure(store)).toBe('ultra');
    for (let t = 0; t < START_PROOF_MS; t += 20) g.frame(20);
    expect(new StartGuard(store).previousFailure()).toEqual({ level: 'ultra', state: 'running' });
  });
  it('odložené stahování Ultra nic neověří, dokud nejsou data nasazená', async () => {
    const store = memStore(), g = new StartGuard(store), mode = new UltraMode();
    const run = () => { for (let t = 0; t < 3 * START_PROOF_MS; t += 20) if (levelReady(true, true, mode.loading)) g.frame(20); };
    let done = (_: number) => {};
    mode.register({ name: 'země', load: () => new Promise<number>((r) => { done = r; }), apply: () => {} });
    g.begin('ultra');
    mode.hold();
    mode.set(true);
    run();
    expect(failure(store)).toBe('ultra');
    mode.release();
    run();
    expect(failure(store)).toBe('ultra');
    done(1);
    await mode.settled();
    run();
    expect(new StartGuard(store).previousFailure()?.state).toBe('running');
    expect(levelReady(true, false, false)).toBe(false);
    expect(levelReady(false, false, true)).toBe(true);
  });
  it('ztráta grafiky se počítá i po ověření a zavření stránky ji nesmaže', () => {
    const store = memStore(), g = new StartGuard(store);
    g.begin('ultra');
    for (let t = 0; t < START_PROOF_MS; t += 20) g.frame(20);
    g.fail(true); // chyba v kódu po ověření úroveň nesnižuje
    expect(new StartGuard(store).previousFailure()?.state).toBe('running');
    g.fail();
    g.away(true);
    expect(failure(store)).toBe('ultra');
  });
  it('odchod během načítání není selhání, po návratu se hlídá dál', () => {
    const store = memStore(), g = new StartGuard(store);
    g.begin('ultra');
    g.away(true);
    expect(failure(store)).toBeNull();
    g.away(false);
    expect(failure(store)).toBe('ultra');
  });
  it('přepnutí za běhu hlídá novou úroveň, vlastní nastavení nic', () => {
    const store = memStore(), g = new StartGuard(store);
    g.begin('high');
    g.begin('ultra');
    expect(failure(store)).toBe('ultra');
    g.begin(null);
    g.fail();
    expect(failure(store)).toBeNull();
  });
  it('náhradní úroveň podle zařízení, z nízké už není kam', () => {
    expect(saferLevel('ultra', 'ultra')).toBe('high');
    expect(saferLevel('ultra', 'medium')).toBe('medium');
    expect(saferLevel('ultra', 'low')).toBe('low');
    expect(saferLevel('high', 'high')).toBe('medium');
    expect(saferLevel('low', 'low')).toBeNull();
  });
  it('poškozený záznam a nedostupné úložiště start neblokují', () => {
    for (const v of ['{', '5', '{"level":"max","state":"failed"}', '{"level":"ultra"}']) expect(failure(memStore(v))).toBeNull();
    const bad: KeyValueStore = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
    expect(failure(bad)).toBeNull();
    expect(() => new StartGuard(bad).begin('ultra')).not.toThrow();
    expect(new StartGuard(null).previousFailure()).toBeNull();
  });
});

/** Jedno spuštění jako v Game: načtení, případné snížení, hlídání a ukládání změn. */
function launch(store: KeyValueStore, recommended: Quality = 'high') {
  const guard = new StartGuard(store);
  let settings = loadSettings(store, 'ultra');
  const lowered = lowerAfterFailure(settings, guard.previousFailure(), recommended);
  if (lowered) settings = lowered.settings;
  const save = () => saveSettings(store, settingsToSave(settings, lowered));
  const begin = () => guard.begin(guardedLevel(settings), isTemporary(settings, lowered) ? guardedLevel({ ...settings, ...lowered.own }) : null);
  if (lowered && !lowered.own) save();
  begin();
  return {
    guard, lowered, settings: () => settings,
    set(patch: Partial<Settings>) { settings = { ...settings, ...patch }; save(); begin(); },
    prove() { for (let t = 0; t < START_PROOF_MS; t += 20) guard.frame(20); },
    close() { guard.away(true); },
  };
}
const ownUltra: Settings = { ...applyPreset(defaultSettings(), 'ultra'), quality: 'custom', treeDensity: 0.3, qualityChosen: true };

describe('snížení po nepovedeném startu', () => {
  it('vlastní grafiku nepřepíše ztlumení, jazyk ani vzhled', () => {
    const store = memStore();
    saveSettings(store, ownUltra);
    launch(store);
    const second = launch(store, 'medium');
    expect(second.settings()).toMatchObject({ quality: 'medium', ultraEffects: false });
    second.set({ muted: true });
    second.set({ language: 'en' });
    expect(loadSettings(store, 'ultra')).toEqual({ ...ownUltra, muted: true, language: 'en' });
    second.prove();
    second.close();
    expect(launch(store).settings()).toMatchObject(graphicsOf(ownUltra));
  });
  it('grafika změněná člověkem se uloží, i když zvolí právě sníženou úroveň', () => {
    for (const q of ['medium', 'low'] as const) {
      const store = memStore();
      saveSettings(store, ownUltra);
      launch(store);
      const second = launch(store, 'medium');
      second.set({ ...applyPreset(second.settings(), q), qualityChosen: true });
      expect(loadSettings(store, 'ultra')).toMatchObject({ quality: q, qualityChosen: true });
    }
  });
  it('vrácení změny zpátky na sníženou úroveň zachová vlastní grafiku', () => {
    const store = memStore();
    saveSettings(store, ownUltra);
    launch(store);
    const second = launch(store, 'medium'), before = graphicsOf(second.settings());
    second.set({ ...applyPreset(second.settings(), 'low'), qualityChosen: true });
    second.set(before);
    expect(loadSettings(store, 'ultra')).toMatchObject(graphicsOf(ownUltra));
  });
  it('když padá i náhrada, jde se níž a na nízké se zůstane', () => {
    const store = memStore();
    saveSettings(store, ownUltra);
    const levels = Array.from({ length: 6 }, () => launch(store, 'high').settings().quality);
    expect(levels).toEqual(['custom', 'high', 'medium', 'low', 'low', 'low']);
    expect(loadSettings(store, 'ultra')).toMatchObject(graphicsOf(ownUltra));
  });
  it('výchozí Ultra se po nepovedeném startu sníží jen jednou', () => {
    const store = memStore();
    launch(store);
    const second = launch(store, 'medium');
    expect(second.lowered).toMatchObject({ from: 'ultra', to: 'medium', own: { quality: 'ultra' } });
    second.close();
    expect(launch(store).settings()).toMatchObject({ quality: 'ultra', qualityChosen: false });
  });
  it('lehčí výchozí úroveň se po nepovedeném startu sníží natrvalo', () => {
    const store = memStore();
    saveSettings(store, { ...applyPreset(defaultSettings(), 'high'), qualityChosen: false });
    launch(store);
    const second = launch(store, 'medium');
    expect(second.lowered).toMatchObject({ from: 'high', to: 'medium', own: null });
    second.prove();
    second.close();
    expect(launch(store).settings()).toMatchObject({ quality: 'medium', qualityChosen: false });
  });
  it('ztráta grafiky po ověření sníží jen jedno spuštění', () => {
    const store = memStore(), first = launch(store);
    first.set({ muted: true });
    first.prove();
    first.guard.fail();
    const second = launch(store, 'medium');
    // Ultra už běžela, proto jen o jednu úroveň
    expect(second.settings().quality).toBe('high');
    second.set({ muted: false });
    second.prove();
    second.close();
    expect(launch(store).settings()).toMatchObject({ quality: 'ultra', qualityChosen: false, muted: false });
  });
  it('nový hráč před volbou grafiky jde po každém nepovedeném startu níž, než byla předvolba', () => {
    const store = memStore();
    // jako Game: předvolba Výkon, pak pojistka; dokud hráč nevybere, nic se neukládá
    const boot = () => {
      const preset = choiceSettings(defaultSettings('ultra'), 'performance', 'high', false);
      const guard = new StartGuard(store), lowered = lowerAfterFailure(preset, guard.previousFailure(), 'high');
      const lowering = lowered && unsavedLowering(lowered, preset), s = lowering?.settings ?? preset;
      guard.begin(guardedLevel(s), isTemporary(s, lowering) ? guardedLevel({ ...s, ...lowering.own }) : null);
      return { s, lowering, guard };
    };
    const first = boot();
    expect(first.s.quality).toBe('high');
    first.guard.fail();
    const second = boot();
    expect(second.s).toMatchObject({ quality: 'medium', autoQuality: true, qualityChosen: false });
    second.guard.fail();
    expect(boot().s.quality).toBe('low');
    // volba člověka se uloží, i když je to snížená úroveň
    const picked = choiceSettings(second.s, 'performance', 'medium', true);
    expect(settingsToSave(picked, second.lowering)).toBe(picked);
  });
});
