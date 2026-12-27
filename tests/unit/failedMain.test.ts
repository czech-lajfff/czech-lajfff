import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import config from '../../vite.config';
import { bootCs, bootEn } from '../../src/i18n/bootStrings';

it('bez hlavního modulu přeloží podtitul, licence i obnovu v obou směrech', () => {
  const plugin = config.plugins?.flat().find(p => p && 'name' in p && p.name === 'build-meta') as unknown as {
    transformIndexHtml(html: string): { html: string };
  };
  const { html } = plugin.transformIndexHtml(readFileSync('index.html', 'utf8'));
  const code = html.match(/<script>([\s\S]*?)<\/script\b[^>]*>/i)![1];
  const hash = createHash('sha256').update(code).digest('base64');
  expect(readFileSync('deploy/Caddyfile', 'utf8')).toContain(`'sha256-${hash}'`);
  const messages = html.match(/<script id="failure-texts" type="application\/json">([\s\S]*?)<\/script\b[^>]*>/i)![1];
  const templates = new Map([...html.matchAll(/<template id="([^"]+)">([\s\S]*?)<\/template>/gi)]
    .map(([, id, markup]) => [id, { content: { cloneNode: (deep: boolean) => deep ? markup : '' } }] as const));
  const buttons = ['cs', 'en'].map(lang => ({ dataset: { lang }, classList: { toggle: vi.fn() }, setAttribute: vi.fn(), onclick: () => {} }));
  const credits = ['ui.credits', 'ui.outdoorFitnessCredits'].map(i18nHtml => ({ dataset: { i18nHtml }, replaceChildren: vi.fn() }));
  const sub = { textContent: '' }, label = { textContent: '' };
  const retry = { textContent: '', classList: { remove: vi.fn() }, onclick: () => {} };
  const document = { documentElement: { lang: 'cs' }, body: {}, querySelector: () => sub,
    querySelectorAll: (s: string) => s.includes('lang-switch') ? buttons : credits,
    getElementById: (s: string) => s === 'failure-texts' ? { textContent: messages } : s === 'loading-text' ? label : s === 'retry-btn' ? retry : templates.get(s) };
  const location = { href: 'https://example.org/?keep=1#start', origin: 'https://example.org', search: '?keep=1', reload: vi.fn() };
  const history = { replaceState: (_state: unknown, _title: string, url: string) => { location.href = url; } };
  const listener = vi.fn();
  runInNewContext(code, { document, window: { addEventListener: listener }, location, history, navigator: { language: 'en-GB' }, URL, URLSearchParams });
  const failed = (src?: string) => listener.mock.calls[0][1]({ target: { tagName: 'SCRIPT', type: 'module', src } });
  // zablokované měření Cloudflare není selhání simulace
  failed('https://static.cloudflareinsights.com/beacon.min.js');
  expect(retry.classList.remove).not.toHaveBeenCalled();
  failed('https://example.org/assets/index.js');
  for (const [i, dictionary] of [bootEn, bootCs, bootEn].entries()) {
    if (i) buttons[i - 1].onclick();
    expect(sub.textContent).toBe(dictionary['ui.tagline']);
    expect(label.textContent).toBe(dictionary['ui.load.moduleFailed']);
    expect(retry.textContent).toBe(dictionary['ui.load.retry']);
    for (const c of credits) expect(c.replaceChildren).toHaveBeenNthCalledWith(i + 1, dictionary[c.dataset.i18nHtml]);
  }
  expect(location.href).toBe('https://example.org/?keep=1&lang=en#start');
  retry.onclick();
  expect(location.reload).toHaveBeenCalledOnce();
});
