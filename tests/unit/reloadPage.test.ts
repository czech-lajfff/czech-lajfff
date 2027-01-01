import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const openingTag = '<script>';
const opening = html.indexOf(openingTag);
if (opening === -1) throw new Error('V index.html chybí úvodní vložený skript.');
const start = opening + openingTag.length;
const end = html.indexOf('</script>', start);
if (end === -1) throw new Error('Úvodní skript v index.html nemá ukončovací značku.');
const script = html.slice(start, end);

function page(hrefs: string[], fetch: (url: string) => Promise<unknown>) {
  const reload = vi.fn(), setTimeout = vi.fn();
  const listeners = new Map<string, (event: unknown) => void>();
  const window: {
    addEventListener(name: string, handler: (event: unknown) => void): void;
    removeEventListener(name: string): void;
    simulationReload?: (prepare?: () => boolean) => Promise<boolean>;
  } = {
    addEventListener: (name, handler) => { listeners.set(name, handler); },
    removeEventListener: name => { listeners.delete(name); },
  };
  reload.mockImplementation(() => { listeners.get('pagehide')?.(undefined); });
  runInNewContext(script, {
    window, location: { reload }, setTimeout, clearTimeout: vi.fn(), fetch,
    sessionStorage: { getItem: () => null, setItem: vi.fn() },
    document: { addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => hrefs.map(href => ({ href })) },
  });
  return { run: window.simulationReload!, reload, setTimeout, listeners };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

it('před obnovením znovu stáhne přednačtené moduly, i když některý selže (#1797)', async () => {
  const pending: (() => void)[] = [];
  const asked: string[] = [];
  const { run, reload } = page(['/assets/a.js', '/assets/b.js'], url => {
    asked.push(url);
    if (url.endsWith('b.js')) return Promise.reject(new Error('síť'));
    return new Promise(resolve => pending.push(() => resolve({ arrayBuffer: () => Promise.resolve() })));
  });
  run();
  await settle();
  expect(asked).toEqual(['/assets/a.js', '/assets/b.js']);
  expect(reload).not.toHaveBeenCalled();
  pending[0]();
  await settle();
  expect(reload).toHaveBeenCalledOnce();
});

it('zaseknuté stahování obnovení nezdrží déle než 10 s a obnoví jen jednou', async () => {
  let release = () => {};
  const { run, reload, setTimeout } = page(['/assets/a.js'], () => new Promise(resolve => { release = () => resolve({ arrayBuffer: () => Promise.resolve() }); }));
  run();
  await settle();
  expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 10_000);
  setTimeout.mock.calls[0][0]();
  release();
  await settle();
  expect(reload).toHaveBeenCalledOnce();
});

it('bez přednačtených modulů obnoví bez čekání na síť nebo časovač', async () => {
  const { run, reload } = page([], () => Promise.reject(new Error('nevolat')));
  expect(await run()).toBe(true);
  expect(reload).toHaveBeenCalledOnce();
});

it('dvojklik sdílí jedno stažení a jedno obnovení', async () => {
  const fetch = vi.fn(async () => ({ arrayBuffer: async () => {} }));
  const { run, reload } = page(['/assets/a.js'], fetch);
  const first = run();
  const second = run();
  await settle();
  expect(fetch).toHaveBeenCalledOnce();
  expect(reload).toHaveBeenCalledOnce();
  expect(second).toBe(first);
});

it('ruční pokus se připojí k probíhajícímu automatickému obnovení', async () => {
  let release = () => {};
  const fetch = vi.fn(() => new Promise(resolve => { release = () => resolve({ arrayBuffer: async () => {} }); }));
  const { run, reload, setTimeout, listeners } = page(['/assets/a.js'], fetch);
  listeners.get('error')!({ target: { tagName: 'SCRIPT', type: 'module' } });
  expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 3000);
  setTimeout.mock.calls[0][0]();
  await settle();
  const manual = run();
  release();
  await settle();
  expect(fetch).toHaveBeenCalledOnce();
  expect(reload).toHaveBeenCalledOnce();
  expect(await manual).toBe(true);
});

it('po zablokovaném obnovení vrátí chybu a dovolí další pokus', async () => {
  const { run, reload } = page([], vi.fn());
  reload.mockImplementationOnce(() => { throw new Error('obnovení zablokováno'); });
  expect(await run()).toBe(false);
  expect(await run()).toBe(true);
  expect(reload).toHaveBeenCalledTimes(2);
});

it('tiché odmítnutí navigace uvolní pokus až po lhůtě a další pokus znovu uloží', async () => {
  const { run, reload, setTimeout, listeners } = page([], vi.fn());
  reload.mockImplementationOnce(() => {});
  const save = vi.fn(() => true);
  const first = run(save);
  await settle();
  expect(run(save)).toBe(first);
  expect(reload).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledOnce();
  expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 20_000);
  setTimeout.mock.calls[0][0]();
  expect(await first).toBe(false);
  expect(listeners.has('pagehide')).toBe(false);
  expect(await run(save)).toBe(true);
  expect(save).toHaveBeenCalledTimes(2);
  expect(reload).toHaveBeenCalledTimes(2);
});
