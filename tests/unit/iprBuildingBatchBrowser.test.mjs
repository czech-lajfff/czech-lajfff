import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ browser: undefined, launch: vi.fn() }));
vi.mock('../../tests/lib/browser.mjs', async importOriginal => ({
  ...(await importOriginal()),
  launchBrowser: state.launch,
}));

import { withIprBuildingBatchBrowser } from '../../tests/dev/lib/ipr-building-batch.mjs';

beforeEach(() => {
  state.browser = { close: vi.fn() };
  state.launch.mockReset().mockResolvedValue(state.browser);
});

it('otevře a zavře jeden prohlížeč pro dávku A/B', async () => {
  await expect(withIprBuildingBatchBrowser(async () => 'hotovo')).resolves.toBe('hotovo');
  expect(state.launch).toHaveBeenCalledOnce();
  expect(state.browser.close).toHaveBeenCalledOnce();
});

it('uzavře sdílený prohlížeč i po chybě jedné dlaždice', async () => {
  await expect(withIprBuildingBatchBrowser(async () => { throw new Error('test dlaždice'); }))
    .rejects.toThrow('test dlaždice');
  expect(state.launch).toHaveBeenCalledOnce();
  expect(state.browser.close).toHaveBeenCalledOnce();
});
