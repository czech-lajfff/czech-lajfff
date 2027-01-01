// Podrobný trh se skládá po krocích: dokud není vyměněný, `ultraMode.loading` platí a benchmark nezačne měřit.
import { Vector3 } from 'three';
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

const eye = new Vector3();
let inSeason = true, update: (dt: number) => void;
let frames: Map<number, (at: number) => void>, id = 0, off = () => {};
/** pustí jeden snímek; čas po 20 ms, každý krok má tak vlastní snímek */
const frame = async () => { const run = [...frames.values()]; frames.clear(); for (const f of run) f(id * 20); await new Promise((ok) => setTimeout(ok, 0)); };
const frameUntilIdle = async () => { let n = 0; while (frames.size && n < 50) { await frame(); n++; } return n; };

beforeEach(() => {
  frames = new Map(); log.length = 0; fail = null; eye.set(0, 0, 0); inSeason = true;
  let clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock += 5);
  vi.stubGlobal('requestAnimationFrame', (f: (at: number) => void) => { frames.set(++id, f); return id; });
  vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n));
  const { register } = ultraMode;
  vi.spyOn(ultraMode, 'register').mockImplementation(function (this: typeof ultraMode, f) {
    const registered = register.call(this, f as never);
    off = registered;
    return registered;
  });
  update = registerUltraMarket({
    tree: new Vector3(), all: [], shown: () => inSeason, setOpen: () => {},
  } as never, {} as never, async () => {}, { people: {}, time: () => ({ hours: 12, abs: 0, open: true }), outdoors: () => false } as never, () => eye);
});
afterEach(() => { ultraMode.set(false); off(); ultraMode.setIdle(false); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const start = async () => { ultraMode.set(true); update(0.1); await vi.waitFor(() => expect(frames.size).toBe(1)); };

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

it('připraví se až v sezóně a v dosahu, skok nezvětší předstih', async () => {
  ultraMode.set(true);
  inSeason = false;
  update(0.1);
  expect(ultraMode.loading).toBe(false);
  inSeason = true;
  eye.x = 1759;
  update(0.1);
  eye.x = 849;
  update(0.1);
  expect(ultraMode.loading).toBe(false);
  eye.x = 671;
  update(0.1);
  expect(ultraMode.loading).toBe(true);
  await vi.waitFor(() => expect(frames.size).toBe(1));
  await frameUntilIdle();
  expect(log).toEqual(['trh']);
});

it('při rychlém přiblížení začne dřív než při stání na stejném místě', async () => {
  ultraMode.set(true);
  eye.x = 1020;
  update(0.1);
  expect(ultraMode.loading).toBe(false);
  eye.x = 1011;
  update(0.1);
  expect(ultraMode.loading).toBe(true);
  await vi.waitFor(() => expect(frames.size).toBe(1));
  await frameUntilIdle();
  expect(log).toEqual(['trh']);
});

it.each([1, 4])('hlavní nabídka zastaví rozpracovaný trh po %i snímcích a po návratu blízko ho nasadí', async count => {
  await start();
  for (let i = 0; i < count; i++) await frame();
  expect(frames.size).toBe(1);
  ultraMode.setIdle(true);
  await frame();
  expect(frames.size).toBe(0);
  expect(ultraMode.loading).toBe(false);
  expect(log).toEqual(['běžný']);
  ultraMode.setIdle(false);
  await frameUntilIdle();
  expect(log).toEqual(['běžný', 'trh']);
});

it('po návratu z nabídky daleko od trhu čeká s navázáním na skutečné přiblížení', async () => {
  await start(); await frame();
  ultraMode.setIdle(true);
  eye.x = 1500;
  ultraMode.setIdle(false);
  expect(frames.size).toBe(0);
  expect(ultraMode.loading).toBe(false);
  update(0.1);
  expect(frames.size).toBe(0);
  eye.x = 500;
  update(0.1);
  await frameUntilIdle();
  expect(log).toEqual(['běžný', 'trh']);
});

it('při vzdálení uprostřed přípravy čeká i po přepnutí Ultra tam a zpět', async () => {
  await start(); await frame();
  eye.x = 850;
  update(0.1);
  expect(frames.size).toBe(0);
  expect(ultraMode.loading).toBe(false);
  ultraMode.set(false);
  ultraMode.set(true);
  expect(frames.size).toBe(0);
  eye.x = 500;
  update(0.1);
  await frameUntilIdle();
  expect(log).toEqual(['běžný', 'trh']);
});
