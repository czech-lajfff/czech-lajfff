import { describe, expect, it, vi } from 'vitest';
import { Runner } from '../../src/benchmark/Runner';
import { BenchmarkSafety, heapTooBig, isOutOfMemory, lastFailure, lighterStart, MEMORY_KEY, planLevels, RUN_KEY } from '../../src/benchmark/safety';
import type { Game } from '../../src/core/Game';
import { applyPreset, defaultSettings, type KeyValueStore } from '../../src/settings/Settings';
import { settingsToSave, START_KEY } from '../../src/settings/startGuard';

const memStore = (data: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } =>
  ({ data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } });

describe('které úrovně benchmark zkouší', () => {
  it('s dostatkem nebo neznámou pamětí všechny, 8 GB samo Ultru nezakáže', () => {
    for (const memory of [undefined, 8, 16, 32]) expect(planLevels(memory, null)).toEqual({ levels: ['ultra', 'high', 'medium', 'low'], reason: null });
  });
  it('do 4 GB nejvýš Střední', () => {
    for (const memory of [1, 2, 4]) expect(planLevels(memory, null)).toEqual({ levels: ['medium', 'low'], reason: 'memory' });
  });
  it('po pádu nižší úroveň než ta, při které stránka skončila', () => {
    expect(planLevels(8, 'ultra')).toEqual({ levels: ['high', 'medium', 'low'], reason: 'crash' });
    expect(planLevels(undefined, 'high')).toEqual({ levels: ['medium', 'low'], reason: 'crash' });
    expect(planLevels(8, 'low')).toEqual({ levels: ['low'], reason: 'crash' });
    expect(planLevels(4, 'ultra')).toEqual({ levels: ['medium', 'low'], reason: 'memory' });
    expect(planLevels(4, 'medium')).toEqual({ levels: ['low'], reason: 'crash' });
  });
  it('na přání všechno', () => {
    expect(planLevels(2, 'ultra', true)).toEqual({ levels: ['ultra', 'high', 'medium', 'low'], reason: null });
  });
  it('mez paměti JS platí jen tam, kde je paměti nejvýš 8 GB', () => {
    expect(heapTooBig(1530, 8, 1200)).toBe(true);
    expect(heapTooBig(1100, 8, 1200)).toBe(false);
    expect(heapTooBig(1530, 16, 1200)).toBe(false);
    expect(heapTooBig(1530, undefined, 1200)).toBe(false);
    expect(heapTooBig(null, 8, 1200)).toBe(false);
  });
});

describe('stránka benchmarku nestartuje v Ultra', () => {
  const ultra = { ...applyPreset(defaultSettings(), 'ultra'), qualityChosen: true };
  it('sníží jen toto spuštění a uloží se vlastní nastavení', () => {
    const l = lighterStart(ultra, planLevels(8, null))!;
    expect(l.settings).toMatchObject({ quality: 'high', ultraEffects: false });
    expect(settingsToSave({ ...l.settings, language: 'en' }, l)).toEqual({ ...ultra, language: 'en' });
    expect(lighterStart({ ...ultra, quality: 'custom', treeDensity: 0.3 }, planLevels(4, null))!.to).toBe('medium');
  });
  it('lehčí a vlastní nastavení bez Ultra nechá být', () => {
    expect(lighterStart(applyPreset(ultra, 'low'), planLevels(8, null))).toBeNull();
    expect(lighterStart(applyPreset(ultra, 'high'), planLevels(8, null))).toBeNull();
    expect(lighterStart({ ...applyPreset(ultra, 'high'), quality: 'custom' }, planLevels(4, null))).toBeNull();
  });
});

describe('záznam o pádu při měření', () => {
  it('ukončená stránka: příště bez Ultra a s doporučením z minula', () => {
    const store = memStore(), first = new BenchmarkSafety(store);
    expect([first.failed, first.safe]).toEqual([null, null]);
    first.begin('high');
    first.remember({ quality: 'medium', fps: 58.4 });
    first.begin('ultra');
    expect(lastFailure(store)).toBe('ultra');
    const second = new BenchmarkSafety(store);
    expect([second.failed, second.safe]).toEqual(['ultra', { quality: 'medium', fps: 58.4 }]);
    expect(store.data[RUN_KEY]).toBe('');
    // platí i při dalších návštěvách, i když mezitím doběhne měření bez Ultra
    second.begin('high');
    second.passed('high');
    expect(new BenchmarkSafety(store).failed).toBe('ultra');
    // až povedená Ultra záznam zruší
    second.begin('ultra');
    second.passed('ultra');
    expect(new BenchmarkSafety(store).failed).toBeNull();
    expect(store.data[START_KEY]).toBeUndefined();
  });
  it('zavření, skrytí ani přerušení není pád', () => {
    const store = memStore(), s = new BenchmarkSafety(store);
    s.begin('ultra');
    s.away(true);
    expect(lastFailure(store)).toBeNull();
    s.away(false);
    expect(lastFailure(store)).toBe('ultra');
    s.end();
    expect(lastFailure(store)).toBeNull();
    s.away(false);
    expect(lastFailure(store)).toBeNull();
  });
  it('při plném úložišti se pád neztratí', () => {
    const store = memStore({ [RUN_KEY]: '{"level":"ultra","state":"pending"}' }), set = store.setItem;
    store.setItem = (k, v) => { if (k === MEMORY_KEY) throw new Error('QuotaExceededError'); set(k, v); };
    expect(new BenchmarkSafety(store).failed).toBe('ultra');
    expect(new BenchmarkSafety(store).failed).toBe('ultra');
    store.setItem = set;
    expect(new BenchmarkSafety(store).failed).toBe('ultra');
    expect([store.data[RUN_KEY], lastFailure(store)]).toEqual(['', 'ultra']);
  });
  it('na skryté kartě se značka zapíše až po návratu', () => {
    const store = memStore(), s = new BenchmarkSafety(store, () => true);
    s.begin('high');
    expect(lastFailure(store)).toBeNull();
    s.away(false);
    expect(lastFailure(store)).toBe('high');
  });
  it('ztráta grafiky zůstane zapsaná i po obnovení stránky', () => {
    const store = memStore(), s = new BenchmarkSafety(store);
    s.begin('ultra');
    s.lost();
    s.away(true);
    expect(lastFailure(store)).toBe('ultra');
  });
  it('pád simulace při měření ohlásí smyčka přes Runner.crash', () => {
    const store = memStore(), s = new BenchmarkSafety(store);
    vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} });
    const game = { renderer: { getContext: () => ({ getExtension: () => null }) } } as unknown as Game;
    const runner = new Runner(game, defaultSettings(), s, () => {});
    vi.unstubAllGlobals();
    s.begin('ultra');
    runner.crash();
    s.away(true);
    expect(lastFailure(store)).toBe('ultra');
    // po dokončeném měření už se pád úrovni nepřipíše
    const later = memStore(), done = new BenchmarkSafety(later);
    done.begin('ultra');
    done.passed('ultra');
    done.lost();
    expect(lastFailure(later)).toBeNull();
  });
  it('nedostatek paměti bez pádu: úroveň se vynechá hned a další měření se hlídá', () => {
    const store = memStore(), s = new BenchmarkSafety(store);
    s.begin('ultra');
    s.exhausted();
    expect([s.failed, store.data[RUN_KEY], lastFailure(store)]).toEqual(['ultra', '', 'ultra']);
    s.begin('high');
    expect(lastFailure(store)).toBe('high');
    s.passed('high');
    expect(lastFailure(store)).toBe('ultra');
    for (const m of ['Array buffer allocation failed', 'out of memory', 'Out of memory', 'allocation size overflow']) expect(isOutOfMemory(new RangeError(m))).toBe(true);
    for (const e of [new TypeError('x is undefined'), 'out of memory', null]) expect(isOutOfMemory(e)).toBe(false);
  });
  it('doporučení z úrovně, která sama spadla, se nenabídne', () => {
    const store = memStore({ [MEMORY_KEY]: '{"failed":"high","safe":{"quality":"high","fps":50}}' });
    expect(new BenchmarkSafety(store).safe).toBeNull();
  });
  it('poškozený záznam a nedostupné úložiště nevadí', () => {
    for (const v of ['{', '5', 'null', '{"failed":"max","safe":{"quality":"<b>","fps":"x"}}']) {
      const s = new BenchmarkSafety(memStore({ [MEMORY_KEY]: v }));
      expect([s.failed, s.safe]).toEqual([null, null]);
    }
    const bad: KeyValueStore = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
    expect(() => new BenchmarkSafety(bad).begin('ultra')).not.toThrow();
    expect(new BenchmarkSafety(null).failed).toBeNull();
  });
});
