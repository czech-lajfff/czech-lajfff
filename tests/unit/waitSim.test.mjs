import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInPage, waitInSim } from '../lib/sim-wait.mjs';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Stránka, jejíž simulace se za každé čekání posune o `step` sekund a hodiny o sekundu. */
function fakePage(step) {
  const game = {
    simTime: 10,
    renderer: { info: { render: { frame: 1 } }, getContext: () => ({ isContextLost: () => false }) },
    paused: false, pauseMenu: {}, photoMode: {}, settingsMenu: {}, lookMenu: {},
    telemetry: { frames: { dts: [] } }, lastFrameAt: 0,
  };
  let clock = 0;
  vi.stubGlobal('window', { game });
  vi.stubGlobal('document', { visibilityState: 'visible' });
  return {
    game,
    now: () => clock,
    evaluate: async (fn, arg) => fn(arg),
    waitForTimeout: async () => { clock += 1000; game.simTime += step; },
  };
}

describe('waitInSim', () => {
  it('vrátí hodnotu podmínky, i když čekání trvá dlouho ve skutečném čase', async () => {
    const page = fakePage(0.05);
    const value = await waitInSim(page, (at) => window.game.simTime >= at && 'hotovo', { sim: 30, arg: 20, now: page.now });
    expect(value).toBe('hotovo');
    expect(page.now()).toBeGreaterThan(30_000);
  });

  it('skončí po uplynutí meze v simulovaném čase', async () => {
    const page = fakePage(1);
    expect(await waitInSim(page, () => false, { sim: 5, now: page.now })).toBe(false);
    expect(page.game.simTime).toBeCloseTo(15);
  });

  it('skončí, když se simulace zastaví', async () => {
    const page = fakePage(0);
    expect(await waitInSim(page, () => false, { sim: 5, stall: 3000, now: page.now })).toBe(false);
    expect(page.now()).toBe(3000);
  });
});

describe('runInPage', () => {
  it('vrátí výsledek async práce bez čekání na příslib evaluate', async () => {
    const page = fakePage(0);
    const value = await runInPage(page, ({ id, n }) => {
      window.__pageJob.start(id);
      Promise.resolve().then(() => window.__pageJob.ok(id, n + 1));
    }, { n: 4 }, 1000);
    expect(value).toBe(5);
  });

  it('předá chybu z práce ve stránce', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = fakePage(0);
    await expect(runInPage(page, ({ id }) => {
      window.__pageJob.start(id);
      Promise.resolve().then(() => window.__pageJob.fail(id, new Error('rozbité')));
    }, undefined, 1000)).rejects.toThrow('rozbité');
  });
});

describe('čekání uvnitř stránky', () => {
  it('přes protokol neposílá příslib ani při souběhu průjezdu a snímku', async () => {
    const page = fakePage(0);
    page.evaluate = async (fn, arg) => {
      const result = fn(arg);
      expect(result).not.toBeInstanceOf(Promise);
      return result;
    };
    const start = ({ id, value }) => window.__pageJob.run(id, async () => {
      await Promise.resolve();
      return value;
    });
    const results = await Promise.all([false, null, { passed: true }].map(value =>
      runInPage(page, start, { value, id: 1 })));
    expect(results).toEqual([false, null, { passed: true }]);
    expect(window.__pageJobs).toEqual({});
  });

  it('předá odmítnutí práce a uklidí její stav', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = fakePage(0);
    await expect(runInPage(page, ({ id }) => window.__pageJob.run(id, async () => {
      throw new Error('chyba průjezdu');
    }))).rejects.toThrow('chyba průjezdu');
    expect(window.__pageJobs).toEqual({});
  });

  it('po vypršení limitu pozdní dokončení neobnoví úlohu', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = fakePage(0);
    let finish;
    await expect(runInPage(page, ({ id }) => window.__pageJob.run(id, () =>
      new Promise(resolve => { finish = resolve; })), undefined, 0)).rejects.toMatchObject({ name: 'TimeoutError' });
    finish(true);
    await Promise.resolve();
    expect(window.__pageJobs).toEqual({});
  });
});
