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
  const inline = /<script>([\s\S]*?)<\/script>/.exec(html);
  expect(inline, 'index.html nemá inline skript').not.toBeNull();
  const hash = createHash('sha256').update(inline![1]).digest('base64');
  const caddy = readFileSync(new URL('../../deploy/Caddyfile', import.meta.url), 'utf8');
  expect(caddy).toContain(`'sha256-${hash}'`);
  const moduleAt = html.indexOf('<script type="module"');
  expect(moduleAt).toBeGreaterThan(-1);
  expect(html.indexOf(inline![0])).toBeLessThan(moduleAt);
});
