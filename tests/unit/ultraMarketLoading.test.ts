// Podrobný trh se skládá po krocích: dokud není vyměněný, `ultraMode.loading` platí a benchmark nezačne měřit.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerUltraMarket } from '../../src/city/ultra/ultraMarket';
import { ultraMode } from '../../src/render/ultraMode';

const log: string[] = [];
let fail: 'build' | 'install' | null = null;
vi.mock('../../src/city/ultra/christmasMarket', () => ({
  loadMarketTextures: async () => ({}), loadMarketShapes: async () => ({}),
  UltraMarket: class {
    root: object | null = null;
    * build() { yield; if (fail === 'build') throw new Error('krok'); yield; this.root = {}; }
    * compile() { yield Promise.resolve(); yield; }
    install() { if (fail === 'install') throw new Error('výměna'); log.push('trh'); }
    uninstall() { log.push('běžný'); }
    setOpen() {}
    update() {}
  },
}));

let frames: Map<number, (at: number) => void>, id = 0, off = () => {};
/** pustí jeden snímek; čas po 20 ms, každý krok má tak vlastní snímek */
const frame = async () => { const run = [...frames.values()]; frames.clear(); for (const f of run) f(id * 20); await new Promise((ok) => setTimeout(ok, 0)); };
const frameUntilIdle = async () => { let n = 0; while (frames.size && n < 50) { await frame(); n++; } return n; };

beforeEach(() => {
  frames = new Map(); log.length = 0; fail = null;
  let clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock += 5);
  vi.stubGlobal('requestAnimationFrame', (f: (at: number) => void) => { frames.set(++id, f); return id; });
  vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n));
  const { register } = ultraMode;
  vi.spyOn(ultraMode, 'register').mockImplementation(function (this: typeof ultraMode, f) { return off = register.call(this, f as never); });
  registerUltraMarket({} as never, {} as never, async () => {}, { time: () => ({ hours: 12, abs: 0, open: true }) } as never);
});
afterEach(() => { ultraMode.set(false); off(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const start = async () => { ultraMode.set(true); await vi.waitFor(() => expect(frames.size).toBe(1)); };

it('`loading` platí, dokud trh není vyměněný', async () => {
  await start();
  let n = 0;
  while (!log.length && n++ < 50) { expect(ultraMode.loading).toBe(true); await frame(); }
  expect(n).toBeGreaterThan(3);
  expect([log, ultraMode.loading]).toEqual([['trh'], false]);
});

it('vypnutí uprostřed skládání čekání ukončí, další zapnutí naváže', async () => {
  await start(); await frame();
  let settled = false; void ultraMode.settled().then(() => { settled = true; });
  ultraMode.set(false); await frame();
  expect([log, ultraMode.loading, settled, frames.size]).toEqual([['běžný'], false, true, 0]);
  ultraMode.set(true); expect(ultraMode.loading).toBe(true);
  await frameUntilIdle();
  expect([log, ultraMode.loading]).toEqual([['běžný', 'trh'], false]);
});

it.each(['build', 'install'] as const)('chyba (%s) čekání ukončí', async (where) => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  fail = where; await start();
  await frameUntilIdle().catch(() => {});
  await new Promise((ok) => setTimeout(ok, 0));
  expect([log, ultraMode.loading]).toEqual([[], false]);
  if (where === 'build') expect(quiet).toHaveBeenCalled();
});
