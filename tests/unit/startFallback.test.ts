import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('../../src/i18n/dictLoader');
  vi.restoreAllMocks();
  vi.resetModules();
});

it('vestavěné texty tlačítka a chyby při startu přežijí nedostupný slovník v cs i en', async () => {
  vi.resetModules();
  vi.doMock('../../src/i18n/dictLoader', () => ({
    initialDicts: {},
    loadLangDict: () => Promise.reject(new Error('slovník se nenačetl')),
  }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const i18n = await import('../../src/i18n');
  expect(i18n.t('ui.load.retry')).toBe('Zkusit znovu');
  expect(i18n.t('ui.load.error', { msg: 'výpadek' })).toBe('Chyba při načítání: výpadek');
  i18n.setLanguage('en');
  expect(i18n.t('ui.load.retry')).toBe('Try again');
  expect(i18n.t('ui.load.error', { msg: 'výpadek' })).toBe('Loading failed: výpadek');
  await Promise.resolve();
});

it('inline obsluha startu v index.html je před modulem a odpovídá hashi v produkčním CSP', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const inline = /<script>([\s\S]*?)<\/script>/i.exec(html);
  expect(inline, 'index.html nemá inline skript').not.toBeNull();
  const hash = createHash('sha256').update(inline![1]).digest('base64');
  const caddy = readFileSync(new URL('../../deploy/Caddyfile', import.meta.url), 'utf8');
  expect(caddy).toContain(`'sha256-${hash}'`);
  const moduleAt = html.search(/<script\s+type="module"/i);
  expect(moduleAt).toBeGreaterThan(-1);
  expect(inline!.index).toBeLessThan(moduleAt);
});

it('časový limit modulu i nečinnosti sítě přeloží i bez staženého slovníku', async () => {
  vi.doMock('../../src/i18n/dictLoader', () => ({
    initialDicts: {},
    loadLangDict: () => Promise.reject(new Error('offline')),
  }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { setLanguage, t } = await import('../../src/i18n');
  const { startErrorText } = await import('../../src/core/startError');
  const { loadStart } = await import('../../src/core/startLoad');
  const { idleFetchError } = await import('../../src/data/idleFetch');
  vi.useFakeTimers();
  try {
    setLanguage('en');
    const idle = idleFetchError(() => t('ui.load.file.terrain'), 10000);
    const pending = loadStart(() => t('ui.load.file.game'), () => new Promise<never>(() => {}), {
      attempts: 1, timeoutMs: 120000,
    }).catch((error: unknown) => error);
    setLanguage('cs');
    await vi.advanceTimersByTimeAsync(120000);
    const error = await pending;
    expect(startErrorText(error)).toBe('Chyba při načítání: kód simulace: vypršel časový limit 120000 ms');
    setLanguage('en');
    expect(startErrorText(error)).toBe('Loading failed: simulation code: timed out after 120000 ms');
    expect(startErrorText(idle)).toBe('Loading failed: terrain: no data received for 10000 ms');
    const oom = new RangeError('Array buffer allocation failed');
    expect(startErrorText(oom)).toContain('low on memory');
    expect(startErrorText(new Error('HTTP 503'))).toBe('Loading failed: HTTP 503');
    setLanguage('cs');
    expect(startErrorText(oom)).toContain('dost volné paměti');
    expect(startErrorText(new Error('out of memory'))).toBe(startErrorText(oom));
    expect(oom.message).toBe('Array buffer allocation failed');
    expect(startErrorText(idle)).toBe('Chyba při načítání: terén: vypršel časový limit 10000 ms bez přijatých dat');
  } finally {
    vi.useRealTimers();
  }
});

it('při výpadku mapy poradí v obou jazycích, při nedostatku paměti zachová původní radu', async () => {
  const { setLanguage } = await import('../../src/i18n');
  const { mapDownloadFailed, startErrorText } = await import('../../src/core/startError');
  const failure = new Error('HTTP 503');
  const wrapped = await Promise.reject(failure).catch(mapDownloadFailed).catch((e: Error) => e);
  expect(wrapped.cause).toBe(failure);
  setLanguage('cs');
  expect(startErrorText(wrapped)).toContain('Zkontroluj připojení');
  setLanguage('en');
  expect(startErrorText(wrapped)).toContain('Check your connection');
  const memory = new Error('out of memory');
  expect(() => mapDownloadFailed(memory)).toThrow(memory);
});

it('za běhu ponechá celý původní jazyk do načtení nového slovníku', async () => {
  let finish!: (dict: Record<string, string>) => void;
  let fail!: (error: Error) => void;
  const load = vi.fn(() => new Promise<Record<string, string>>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  }));
  vi.doMock('../../src/i18n/dictLoader', () => ({
    initialDicts: { cs: { 'ui.saveExport': 'Český export' } },
    loadLangDict: load,
  }));
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { getLanguage, onLanguageChange, requestLanguage, ensureLanguage, t } = await import('../../src/i18n');
  const changes = vi.fn();
  onLanguageChange.push(changes);

  const failedRequest = requestLanguage('en');
  const failed = ensureLanguage('en');
  fail(new Error('offline'));
  await expect(failed).rejects.toThrow('offline');
  await expect(failedRequest).resolves.toBe(false);
  expect(errorLog).toHaveBeenCalledTimes(1);
  expect(getLanguage()).toBe('cs');
  expect(t('ui.saveExport')).toBe('Český export');
  expect(changes).not.toHaveBeenCalled();

  const superseded = requestLanguage('en');
  const pending = ensureLanguage('en');
  expect(getLanguage()).toBe('cs');
  await expect(requestLanguage('cs')).resolves.toBe(true); // Později dokončený požadavek nesmí přepsat poslední volbu.
  finish({ 'ui.saveExport': 'English export' });
  await pending;
  await expect(superseded).resolves.toBe(false);
  expect(getLanguage()).toBe('cs');
  expect(changes).not.toHaveBeenCalled();

  await expect(requestLanguage('en')).resolves.toBe(true);
  expect(getLanguage()).toBe('en');
  expect(t('ui.saveExport')).toBe('English export');
  expect(changes).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(2);
});
