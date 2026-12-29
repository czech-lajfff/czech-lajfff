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
    evaluate: vi.fn().mockResolvedValueOnce(0.4).mockRejectedValueOnce(new Error('Page closed')),
    waitForFunction: vi.fn().mockRejectedValue(error),
  };
  await expect(waitForSim(page, 0.8, 50_000)).rejects.toBe(error);
  expect(log).toHaveBeenCalledWith(expect.stringContaining('waitForSim(0.8)'), error);
  expect(page.waitForFunction).toHaveBeenCalledTimes(1);
});

it('při vypršení zachová časovou mez a vypíše stav stránky', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const error = Object.assign(new Error('Timeout'), { name: 'TimeoutError' });
  const state = { rendered: 2, paused: true };
  const page = {
    evaluate: vi.fn().mockResolvedValueOnce(0.4).mockResolvedValueOnce(state),
    waitForFunction: vi.fn().mockRejectedValue(error),
  };
  await expect(waitForSim(page, 0.8, 50_000)).rejects.toMatchObject({ cause: error });
  expect(page.waitForFunction.mock.calls[0][2]).toEqual({ timeout: 50_000 });
  expect(log).toHaveBeenCalledWith('waitForSim(0.8)', state);
});

it('neodpovídající stránka nezadrží původní chybu čekání', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const error = Object.assign(new Error('Timeout'), { name: 'TimeoutError' });
  const page = {
    evaluate: vi.fn().mockResolvedValueOnce(2).mockReturnValueOnce(new Promise(() => {})),
    waitForFunction: vi.fn().mockRejectedValue(error),
  };
  const failed = expect(waitForSim(page, 0.8, 50_000)).rejects.toMatchObject({ cause: error });
  await vi.advanceTimersByTimeAsync(1000);
  await failed;
  expect(vi.getTimerCount()).toBe(0);
});
