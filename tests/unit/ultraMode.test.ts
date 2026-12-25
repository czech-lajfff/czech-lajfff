// Přihláška doplňku Ultra, která se po nasazení ještě připravuje (nahrává na grafickou kartu).
import { expect, it, vi } from 'vitest';
import { UltraMode } from '../../src/render/ultraMode';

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
