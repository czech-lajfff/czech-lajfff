import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SideFiles } from '../../src/world/gardens';

const files = (wait: number, lateWait?: number) => new SideFiles('/data/', (tx, tz) => `f_${tx}_${tz}.bin`, async (buf) => buf.byteLength, wait, lateWait);
const later = <T>(ms: number, value: () => T) => new Promise<T>((resolve) => { setTimeout(() => resolve(value()), ms); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function serve(delay: number) {
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('index.json')
    ? new Response(JSON.stringify({ tiles: [[1, 2]] })) : later(delay, () => ({ ok: true, arrayBuffer: () => later(0, () => new ArrayBuffer(7)) })));
}

it('vytížené vlákno nezahodí soubor, který mezitím dorazil', async () => {
  serve(120);
  const read = files(100).read(1, 2);
  // První kontrola lhůty se dostane na řadu o 1,3 s později. Data čekají hned za ní.
  const now = Date.now;
  vi.spyOn(Date, 'now').mockImplementation(() => now() + 1300);
  await vi.advanceTimersByTimeAsync(121);
  expect(await read).toBe(7);
});

it('pomalý soubor dlaždici nezdrží, dočte se a předá se dodatečně bez varování; chybějící dlaždice se nestahuje', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), late = vi.fn();
  serve(300);
  const pending = files(60).read(1, 2, late);
  await vi.advanceTimersByTimeAsync(61);
  expect(await pending).toBeUndefined();
  expect(late).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(240);
  expect(late).toHaveBeenCalledWith(7);
  expect(await files(60).read(5, 5, late)).toBeUndefined();
  expect(late).toHaveBeenCalledOnce();
  expect(warn).not.toHaveBeenCalled();
});

it('zaseknuté stahování se zruší, zkusí se znovu a data se předají bez varování', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), late = vi.fn(), signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('index.json')) return new Response(JSON.stringify({ tiles: [[1, 2]] }));
    signals.push(init!.signal!);
    return signals.length === 1 ? new Promise(() => {}) : new Response(new ArrayBuffer(7));
  });
  const pending = files(40, 100).read(1, 2, late);
  await vi.advanceTimersByTimeAsync(41);
  expect(await pending).toBeUndefined();
  await vi.advanceTimersByTimeAsync(101);
  expect(late).toHaveBeenCalledWith(7);
  expect(signals).toHaveLength(2);
  expect(signals[0].aborted).toBe(true);
  expect(warn).not.toHaveBeenCalled();
});

it('dvakrát zaseknuté stahování a opakovaná chyba po lhůtě ohlásí selhání jednou a nic nepředají', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), late = vi.fn();
  serve(1500);
  const pending = files(40, 100).read(1, 2, late);
  await vi.advanceTimersByTimeAsync(41);
  expect(await pending).toBeUndefined();
  expect(warn).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(202);
  expect(warn).toHaveBeenCalledWith('Soubor f_1_2.bin:', 'vypršela lhůta 100 ms');
  serve(100);
  const broken = new SideFiles('/data/', () => 'f.bin', async () => { throw new Error('poškozený'); }, 40);
  const damaged = broken.read(1, 2, late);
  await vi.advanceTimersByTimeAsync(41);
  expect(await damaged).toBeUndefined();
  await vi.advanceTimersByTimeAsync(60);
  expect(warn).toHaveBeenLastCalledWith('Soubor f.bin:', 'poškozený');
  expect(warn).toHaveBeenCalledTimes(2); expect(late).not.toHaveBeenCalled();
});

it('varování předá název složky odděleně od textu', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
  const dir = '/data/%s/';
  const side = new SideFiles(dir, () => 'f.bin', async () => 1);
  expect(await side.read(1, 2)).toBeUndefined();
  expect(warn).toHaveBeenCalledWith('Rejstřík', dir, 'se nenačetl:', 'offline');
});
