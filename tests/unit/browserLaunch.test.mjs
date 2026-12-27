import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { launch, TimeoutError } = vi.hoisted(() => ({
  launch: vi.fn(),
  TimeoutError: class extends Error {},
}));
vi.mock('@playwright/test', () => ({ chromium: { launch }, errors: { TimeoutError }, firefox: {}, webkit: {} }));

beforeEach(() => {
  vi.resetModules();
  launch.mockReset();
  vi.stubEnv('DISPLAY', ':99');
  vi.stubEnv('PW_BROWSER', 'chromium');
  vi.stubEnv('PW_GL', 'mesa');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('spuštění Chromia na Mese', () => {
  it('po vypršení lhůty spustí nový proces a zaznamená stderr', async () => {
    const browser = {};
    launch.mockRejectedValueOnce(new TimeoutError('Timeout\n[pid=24][err] zablokovaný start'))
      .mockResolvedValueOnce(browser);
    const { launchBrowser } = await import('../lib/browser.mjs');
    await expect(launchBrowser()).resolves.toBe(browser);
    expect(launch).toHaveBeenCalledTimes(2);
    expect(launch).toHaveBeenNthCalledWith(1, expect.objectContaining({ timeout: 45_000 }));
    expect(launch.mock.calls[0]).toEqual(launch.mock.calls[1]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('pokus 1/2'), '\n[pid=24][err] zablokovaný start');
  });

  it('po druhém timeoutu ponechá původní příčinu a třetí pokus nezačne', async () => {
    const timeout = new TimeoutError('Timeout');
    launch.mockRejectedValue(timeout);
    const { launchBrowser } = await import('../lib/browser.mjs');
    await expect(launchBrowser()).rejects.toMatchObject({
      message: expect.stringMatching(/^Chyba prostředí: .*pokus 2\/2/),
      cause: timeout,
    });
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('neopakuje jiný druh chyby ani spuštění s jiným vykreslovačem', async () => {
    const failure = new Error('Chybí binárka');
    launch.mockRejectedValueOnce(failure);
    const { launchBrowser } = await import('../lib/browser.mjs');
    await expect(launchBrowser()).rejects.toBe(failure);
    expect(launch).toHaveBeenCalledTimes(1);

    vi.stubEnv('PW_GL', 'swiftshader');
    vi.resetModules();
    const timeout = new TimeoutError('Timeout');
    launch.mockRejectedValueOnce(timeout);
    const swiftshader = await import('../lib/browser.mjs');
    await expect(swiftshader.launchBrowser()).rejects.toBe(timeout);
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it.each([['mesa', true], ['swiftshader', false], ['gpu', false]])('hlídač zatuhnutí GPU vypíná jen na Mese (%s)', async (gl, off) => {
    vi.stubEnv('PW_GL', gl);
    launch.mockRejectedValueOnce(new Error('konec'));
    const { launchBrowser } = await import('../lib/browser.mjs');
    await expect(launchBrowser()).rejects.toThrow('konec');
    expect(launch.mock.calls[0][0].args.includes('--disable-gpu-watchdog')).toBe(off);
  });
});

describe('vypnutí anizotropie na Mese 22', () => {
  it('mění jen Mesu 22 a prázdnou, nečíselnou ani už nastavenou hodnotu nemění', async () => {
    const { mesa22ExtensionOverride } = await import('../lib/browser.mjs');
    expect(mesa22ExtensionOverride('', undefined)).toBeNull();
    expect(mesa22ExtensionOverride(undefined, undefined)).toBeNull();
    expect(mesa22ExtensionOverride('abc', undefined)).toBeNull();
    expect(mesa22ExtensionOverride('22.3.6-1+deb12u2', undefined)).toBe('-GL_EXT_texture_filter_anisotropic');
    expect(mesa22ExtensionOverride('25.0.7', undefined)).toBeNull();
    expect(mesa22ExtensionOverride('22.3.6-1+deb12u2', '-GL_EXT_texture_filter_anisotropic')).toBeNull();
    expect(mesa22ExtensionOverride('22.3.6-1+deb12u2', '-GL_OTHER')).toBe('-GL_OTHER,-GL_EXT_texture_filter_anisotropic');
  });
});

describe('kvalita nočních scénářů', () => {
  const base = 'http://localhost:5173/?lang=cs#start';
  const nightly = 'org/repo/.github/workflows/nightly.yml@refs/heads/main';

  it.each([
    ['long-e2e', base, 'http://localhost:5173/?lang=cs&quality=medium#start'],
    ['long-e2e', 'http://localhost:5173/?quality=low', 'http://localhost:5173/?quality=low'],
    ['browser', base, base],
  ])('atrakce otevřou v %s správnou adresu pro %s', async (job, url, expected) => {
    vi.stubEnv('GITHUB_JOB', job);
    vi.stubEnv('GITHUB_WORKFLOW_REF', nightly);
    vi.stubEnv('GAME_URL', url);
    vi.stubEnv('DEBUG', 'test'); // Bez prohlížeče nepotřebujeme dočasný soubor pro stderr.
    const browser = await import('../lib/browser.mjs');
    const stop = new Error('Zastaveno při navigaci');
    const goto = vi.fn().mockRejectedValue(stop);
    vi.spyOn(browser, 'launchBrowser').mockResolvedValue({ newPage: async () => ({ on() {}, goto }) });
    vi.doMock('node:fs', () => ({ mkdirSync() {} }));
    try {
      await expect(import('../lib/attractions.mjs')).rejects.toBe(stop);
      expect(goto).toHaveBeenCalledWith(expected);
    } finally {
      vi.doUnmock('node:fs');
    }
  });

  it('v nočním běhu nastaví medium a zachová výslovnou volbu kvality', async () => {
    vi.stubEnv('GITHUB_JOB', 'long-e2e');
    vi.stubEnv('GITHUB_WORKFLOW_REF', nightly);
    vi.stubEnv('GAME_URL', base);
    const { scenarioUrl, gameUrl } = await import('../lib/browser.mjs');
    expect(scenarioUrl(base).href).toBe('http://localhost:5173/?lang=cs&quality=medium#start');
    expect(scenarioUrl(base, 'low').searchParams.get('quality')).toBe('low');
    expect(gameUrl().searchParams.get('quality')).toBe('medium');
    vi.stubEnv('GAME_URL', 'http://localhost:5173/?quality=high&lang=cs');
    expect(gameUrl().searchParams.get('quality')).toBe('high');
    expect(scenarioUrl(process.env.GAME_URL, 'low').searchParams.get('quality')).toBe('high');
    const { startGame } = await import('../lib/start-game.mjs');
    const page = { url: () => base.replace('#start', '&quality=medium'), locator: () => ({ press() {} }), evaluate: async () => 'low' };
    await expect(startGame(page, { ready: false })).rejects.toThrow('Úroveň grafiky je low, čekala se medium');
  });

  it('jinde zachová adresu i volbu skriptu', async () => {
    const { scenarioUrl } = await import('../lib/browser.mjs');
    for (const [job, workflow] of [['browser', nightly], ['long-e2e', nightly.replace('nightly.yml', 'ci.yml')], [undefined, undefined]]) {
      vi.stubEnv('GITHUB_JOB', job);
      vi.stubEnv('GITHUB_WORKFLOW_REF', workflow);
      expect(scenarioUrl(base).href).toBe(base);
      expect(scenarioUrl(base, 'low').href).toBe(base);
    }
  });
});
