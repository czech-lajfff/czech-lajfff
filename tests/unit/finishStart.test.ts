import { expect, it, vi } from 'vitest';
import { finishStart } from '../../src/core/finishStart';

it('po chybě během obnovy interiéru skrytí karty nepřepíše pozici a nový pokus zůstane dostupný', async () => {
  let started = false, saved = 'byt';
  const game = { abortStart() { started = false; } };
  const loading = { remove: vi.fn() };
  const failed = vi.fn(() => { if (started) saved = 'ulice'; });
  const error = new Error('loadGardens');
  const go = () => finishStart(game, async () => {
    await Promise.resolve();
    started = true;
    throw error;
  }, loading, failed);
  await go();
  expect(failed).toHaveBeenCalledWith(error);
  expect(started).toBe(false);
  expect(saved).toBe('byt');
  expect(loading.remove).not.toHaveBeenCalled();
});

it('úspěšný start odstraní načítání až po obnově', async () => {
  const game = { abortStart: vi.fn() }, loading = { remove: vi.fn() }, failed = vi.fn();
  await finishStart(game, async () => { expect(loading.remove).not.toHaveBeenCalled(); }, loading, failed);
  expect(loading.remove).toHaveBeenCalledOnce();
  expect(game.abortStart).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();
});
