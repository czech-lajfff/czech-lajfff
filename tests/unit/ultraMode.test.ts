// Přihláška doplňku Ultra, která se po nasazení ještě připravuje (nahrává na grafickou kartu).
import { expect, it, vi } from 'vitest';
import { KEEP_MS, UltraMode } from '../../src/render/ultraMode';

const turn = () => new Promise((ok) => setTimeout(ok, 0));

it('`loading` a `settled` čekají i na přípravu po nasazení', async () => {
  const mode = new UltraMode(); let finish = () => {}, settled = false;
  mode.register({ name: 'auta', load: async () => 1, apply: () => new Promise<void>((ok) => { finish = ok; }) });
  expect(mode.loading).toBe(false);
  mode.set(true); void mode.settled().then(() => { settled = true; });
  await turn();
  expect([mode.loading, settled]).toEqual([true, false]);
  finish(); await turn();
  expect([mode.loading, settled]).toEqual([false, true]);
});

it('vypnutí uprostřed přípravy čekání ukončí a její pozdní konec nezkrátí novou', async () => {
  const mode = new UltraMode(), ends: (() => void)[] = [];
  mode.register({ name: 'auta', load: async () => 1, apply: () => new Promise<void>((ok) => { ends.push(ok); }) });
  mode.set(true); await turn();
  mode.set(false); expect(mode.loading).toBe(false);
  mode.set(true); expect(mode.loading).toBe(true);
  ends[0](); await turn(); expect(mode.loading).toBe(true);
  ends[1](); await turn(); expect(mode.loading).toBe(false);
});

it('chyba přípravy se vypíše a čekání skončí, doplněk bez slibu čekání nezačne', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {}), mode = new UltraMode();
  mode.register({ name: 'auta', load: async () => 1, apply: () => Promise.reject(new Error('karta')) });
  mode.register({ name: 'metro', load: async () => 1, apply: () => 3 });
  mode.set(true); await turn();
  expect(mode.loading).toBe(false); expect(quiet).toHaveBeenCalledTimes(1);
  quiet.mockRestore();
});

it('doplněk s `unload` drží data chvíli po vypnutí, potom je uvolní a další zapnutí je připraví znovu', async () => {
  let now = 0, made = 0; const log: string[] = [], mode = new UltraMode(() => now);
  const feature = { load: async () => ++made, apply: (n: number) => { log.push(`+${n}`); }, remove: (n: number) => { log.push(`-${n}`); } };
  mode.register({ ...feature, name: 'auta', part: 'cars', unload: (n) => { log.push(`x${n}`); } });
  mode.set(true); await turn();
  now = KEEP_MS * 5; mode.update(); // zapnutý se neuvolní nikdy
  mode.set(false); now += KEEP_MS - 1; mode.update();
  mode.set(true); mode.set(true, ['cars']); now += KEEP_MS - 1; mode.update(); // hodiny běží od posledního vypnutí
  expect(log.splice(0)).toEqual(['+1', '-1', '+1', '-1']);
  now++; mode.update(); mode.update(); expect(log.splice(0)).toEqual(['x1']);
  mode.set(true); expect(mode.loading).toBe(true); await turn();
  expect(log.splice(0)).toEqual(['+2']);
});

it('data stažená až po vypnutí se také uvolní', async () => {
  let now = 0; const mode = new UltraMode(() => now), gone: number[] = [];
  mode.register({ name: 'auta', load: async () => 7, apply: () => {}, unload: (n) => { gone.push(n); } });
  mode.set(true); mode.set(false); now = 50; await turn();
  now = KEEP_MS; mode.update(); expect(gone).toEqual([]);
  now = KEEP_MS + 50; mode.update(); expect(gone).toEqual([7]);
});

it('odhlášení uvolní hotový kit i kit doručený až po odhlášení', async () => {
  const mode = new UltraMode(), gone: number[] = [];
  const offReady = mode.register({ name: 'auta', load: async () => 1, apply: () => {}, unload: (n) => { gone.push(n); } });
  mode.set(true); await turn();
  offReady();
  expect(gone).toEqual([1]);

  let finish!: (n: number) => void;
  const offPending = mode.register({ name: 'mosty', load: () => new Promise<number>((ok) => { finish = ok; }), apply: () => {}, unload: (n) => { gone.push(n); } });
  await turn();
  offPending();
  expect(gone).toEqual([1]);
  finish(2); await turn();
  expect(gone).toEqual([1, 2]);
});
