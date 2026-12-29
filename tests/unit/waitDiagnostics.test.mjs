import { afterEach, expect, it, vi } from 'vitest';
import { beginWait, crowdSettled, waitState } from '../lib/wait-diagnostics.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('změří průchody rendereru a při převlékání nezapočte variantu dvakrát', () => {
  const game = {
    renderer: { info: { render: { frame: 9 } }, getContext: () => ({ isContextLost: () => false }) },
    simTime: 0.4, paused: true, pauseMenu: { open: true }, photoMode: {}, settingsMenu: {}, lookMenu: {},
    telemetry: { frames: { dts: [12, 340] } }, lastFrameAt: performance.now(),
    attractions: { newYear: { crowdsBuilt: false, crowd: { variant: new Map([[1, 0], [2, 1]]), queue: [2, 3] } } },
    waitSim: vi.fn(),
  };
  vi.stubGlobal('window', { game });
  vi.stubGlobal('document', { visibilityState: 'visible' });
  expect(beginWait()).toBe(0.4);
  expect(game.waitSim).not.toHaveBeenCalled();
  expect(crowdSettled(30_000)).toBe(false);
  game.renderer.info.render.frame += 3;
  expect(crowdSettled(30_000)).toBe(false);
  expect(waitState(true)).toMatchObject({
    rendered: 3, lastFrameMs: 340, paused: true, pauseMenu: true, contextLost: false,
    crowd: { done: 1, total: 3, queued: 2 },
  });
  beginWait(0.05);
  expect(game.waitSim).toHaveBeenCalledTimes(1);
  expect(game.waitSim).toHaveBeenCalledWith(0.05);
});

it('na dav čeká, dokud přibývá, a skončí až po době beze změny', () => {
  const crowd = { variant: new Map(), queue: [1, 2, 3] };
  const newYear = { crowdsBuilt: false, crowd };
  const render = { frame: 0 };
  vi.stubGlobal('window', { game: { renderer: { info: { render } }, simTime: 0, attractions: { newYear } } });
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  expect(crowdSettled(30_000)).toBe(false);
  now.mockReturnValue(30_000);
  crowd.queue.pop();
  expect(crowdSettled(30_000)).toBe(false);
  now.mockReturnValue(60_000);
  expect(crowdSettled(30_000)).toBe(false);
  now.mockReturnValue(60_001);
  // doba uplynula, ale stroj skoro nekreslil: ještě nestojí
  render.frame = 29;
  expect(crowdSettled(30_000)).toBe(false);
  render.frame = 30;
  expect(crowdSettled(30_000)).toBe('stalled');
  newYear.crowdsBuilt = true;
  expect(crowdSettled(30_000)).toBe('built');
});

it('při ztrátě stránky zachová původní chybu i při selhání diagnostiky', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const error = new Error('Execution context was destroyed');
  const page = {
    evaluate: vi.fn().mockResolvedValueOnce(0.4).mockRejectedValueOnce(error).mockRejectedValueOnce(new Error('Page closed')),
    waitForTimeout: vi.fn(),
  };
  await expect(waitForSim(page, 0.8, 50_000)).rejects.toBe(error);
  expect(log).toHaveBeenCalledWith(expect.stringContaining('waitForSim(0.8)'), error);
  expect(page.waitForTimeout).not.toHaveBeenCalled();
});

it('při vypršení zachová časovou mez a vypíše stav stránky', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const state = { rendered: 2, paused: true };
  let calls = 0;
  const page = {
    evaluate: vi.fn(async () => {
      calls++;
      if (calls === 1) return 0.4;
      if (calls === 2) return 0.4;
      return state;
    }),
    waitForTimeout: vi.fn(async () => {}),
  };
  await expect(waitForSim(page, 0.8, 0)).rejects.toMatchObject({ cause: { name: 'TimeoutError' } });
  expect(log).toHaveBeenCalledWith('waitForSim(0.8)', state);
});

it('neodpovídající stránka nezadrží původní chybu čekání', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let calls = 0;
  const page = {
    evaluate: vi.fn(() => {
      calls++;
      if (calls === 1) return Promise.resolve(2);
      if (calls === 2) return Promise.resolve(2);
      return new Promise(() => {});
    }),
    waitForTimeout: vi.fn(async () => {}),
  };
  const failed = expect(waitForSim(page, 0.8, 0)).rejects.toMatchObject({ cause: { name: 'TimeoutError' } });
  await vi.advanceTimersByTimeAsync(1000);
  await failed;
  expect(vi.getTimerCount()).toBe(0);
});
