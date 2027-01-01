import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import config from '../../vite.config';
import { bootCs, bootEn } from '../../src/i18n/bootStrings';

it.each([
  ['en-GB', null, bootEn],
  ['cs-CZ', null, bootCs],
  ['en-GB', 'cs', bootCs],
  ['cs-CZ', 'en', bootEn],
] as const)('přeloží první snímek i chybu modulu (%s, uložený jazyk %s)', async (language, saved, initial) => {
  const plugin = config.plugins?.flat().find(p => p && 'name' in p && p.name === 'build-meta') as unknown as {
    transformIndexHtml(html: string): { html: string };
  };
  const { html } = plugin.transformIndexHtml(readFileSync('index.html', 'utf8'));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  expect(scripts).toHaveLength(2);
  for (const code of scripts) {
    const hash = createHash('sha256').update(code).digest('base64');
    expect(readFileSync('deploy/Caddyfile', 'utf8')).toContain(`'sha256-${hash}'`);
  }
  const messages = html.match(/<script id="failure-texts" type="application\/json">([\s\S]*?)<\/script\b[^>]*>/i)![1];
  const templates = new Map([...html.matchAll(/<template id="([^"]+)">([\s\S]*?)<\/template>/gi)]
    .map(([, id, markup]) => [id, { content: { cloneNode: (deep: boolean) => deep ? markup : '' } }] as const));
  const buttons = ['cs', 'en'].map(lang => ({ dataset: { lang }, classList: { toggle: vi.fn() }, setAttribute: vi.fn(), onclick: () => {} }));
  const credits = ['ui.credits', 'ui.outdoorFitnessCredits'].map(i18nHtml => ({ dataset: { i18nHtml }, replaceChildren: vi.fn() }));
  const sub = { textContent: '' }, label = { textContent: '' };
  const percent = { textContent: '' }, announcement = { textContent: '' };
  const places = ['ui.load.place', 'ui.load.fact'].map(i18n => ({ dataset: { i18n }, textContent: '' }));
  const retry = { textContent: '', classList: { remove: vi.fn() }, onclick: () => {} };
  const events = new EventTarget();
  const document = { addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events), documentElement: { lang: 'cs' }, body: {}, querySelector: () => sub,
    querySelectorAll: (s: string) => s.includes('lang-switch') ? buttons : s.includes('loading-place') ? places : credits,
    getElementById: (s: string) => s === 'failure-texts' ? { textContent: messages } : s === 'loading-text' ? label : s === 'retry-btn' ? retry : s === 'loading-percent' ? percent : s === 'loading-announcement' ? announcement : templates.get(s) };
  const location = { href: 'https://example.org/?keep=1#start', origin: 'https://example.org', search: '?keep=1', reload: vi.fn() };
  const history = { replaceState: (_state: unknown, _title: string, url: string) => { location.href = url; } };
  const listener = vi.fn();
  const windowEvents = new EventTarget();
  const window = {
    addEventListener: (name: string, handler: EventListener) => {
      listener(name, handler);
      windowEvents.addEventListener(name, handler);
    },
    removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
  };
  location.reload.mockImplementation(() => { windowEvents.dispatchEvent(new Event('pagehide')); });
  const localStorage = { getItem: () => JSON.stringify({ language: saved }) };
  for (const code of scripts) runInNewContext(code, { document, window, location, history, navigator: { language }, localStorage, URL, URLSearchParams, Event, setTimeout, clearTimeout });
  expect(sub.textContent).toBe(initial['ui.tagline']);
  expect(label.textContent).toBe(initial['ui.loading']);
  for (const c of credits) expect(c.replaceChildren).toHaveBeenCalledWith(initial[c.dataset.i18nHtml]);
  const failed = (src?: string) => listener.mock.calls[0][1]({ target: { tagName: 'SCRIPT', type: 'module', src } });
  // zablokované měření Cloudflare není selhání simulace
  failed('https://static.cloudflareinsights.com/beacon.min.js');
  expect(retry.classList.remove).not.toHaveBeenCalled();
  failed('https://example.org/assets/index.js');
  for (const [i, dictionary] of [initial, bootCs, bootEn].entries()) {
    if (i) buttons[i - 1].onclick();
    expect(sub.textContent).toBe(dictionary['ui.tagline']);
    expect(label.textContent).toBe(dictionary['ui.load.moduleFailed']);
    expect(retry.textContent).toBe(dictionary['ui.load.retry']);
    const percentLabel = dictionary['ui.load.percent'];
    expect(typeof percentLabel).toBe('string');
    expect(percent.textContent).toBe(String(percentLabel).replace('{amount}', '0'));
    expect(announcement.textContent).toBe(label.textContent);
    for (const place of places) expect(place.textContent).toBe(dictionary[place.dataset.i18n]);
    for (const c of credits) expect(c.replaceChildren).toHaveBeenNthCalledWith(i + 2, dictionary[c.dataset.i18nHtml]);
  }
  expect(location.href).toBe('https://example.org/?keep=1&lang=en#start');
  retry.onclick();
  await new Promise(resolve => setImmediate(resolve));
  expect(location.reload).toHaveBeenCalledOnce();
});

it.each(['json', 'render'])('chyba úvodního překladu (%s) nehlásí selhání modulu', fault => {
  const script = readFileSync('index.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/i)![1];
  const ready = vi.fn(), retry = { classList: { remove: vi.fn() } };
  const broken = vi.fn(() => { throw new Error('render'); });
  const messages = { textContent: fault === 'json' ? '{' : JSON.stringify({ en: bootEn }) };
  const document = {
    addEventListener: ready, documentElement: {}, querySelector: broken, querySelectorAll: () => [],
    getElementById: (id: string) => id === 'failure-texts' ? messages : id === 'retry-btn' ? retry : {},
  };
  runInNewContext(script, { document, window: { addEventListener: vi.fn() }, location: { search: '?lang=en' }, URLSearchParams });
  const listener = ready.mock.calls.find(([name]) => name === 'loading-ready')![1];
  expect(() => listener()).not.toThrow();
  expect(broken).toHaveBeenCalledTimes(fault === 'render' ? 1 : 0);
  expect(retry.classList.remove).not.toHaveBeenCalled();
});

it('obnoví stránku nejvýš jednou a po startu chybu ignoruje', async () => {
  const script = readFileSync('index.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/i)![1];
  const storage = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };
  const page = () => {
    const document = new EventTarget();
    const window = new EventTarget();
    const setTimeout = vi.fn();
    const reload = vi.fn(() => { window.dispatchEvent(new Event('pagehide')); });
    runInNewContext(script, {
      document: Object.assign(document, { getElementById: () => null, readyState: 'loading' }),
      window, sessionStorage, setTimeout, clearTimeout,
      location: { origin: 'https://example.org', reload },
    });
    const target = { tagName: 'SCRIPT', type: 'module', src: 'https://example.org/assets/index.js' };
    const fail = () => window.dispatchEvent(Object.defineProperty(new Event('error'), 'target', { value: target }));
    return { document, fail, setTimeout, reload };
  };
  const first = page();
  first.fail();
  first.fail();
  expect(first.setTimeout).toHaveBeenCalledWith(expect.any(Function), 3000);
  expect(first.setTimeout).toHaveBeenCalledOnce();
  await first.setTimeout.mock.calls[0][0]();
  expect(first.reload).toHaveBeenCalledOnce();
  const second = page();
  second.fail();
  expect(second.setTimeout).not.toHaveBeenCalled();
  const running = page();
  running.document.dispatchEvent(new Event('simulation-entry-started'));
  running.fail();
  expect(running.setTimeout).not.toHaveBeenCalled();
  expect(storage.size).toBe(0);
});
