import { T, isNightlyScenario } from './browser.mjs';

/**
 * Podmínka pro page.waitForFunction: hra skutečně běží bez ohledu na FPS.
 * Vyžaduje `started`, růst `game.simTime` mezi dvěma vzorky a aspoň `minFrames`
 * celkem vykreslených snímků (`renderer.info.render.frame`, tedy počet průchodů
 * rendereru od startu, ne počet snímků v klouzavém okně telemetrie).
 * Zamrzlá smyčka (simTime stojí) nebo pád při startu podmínku nikdy nesplní.
 */
export function gameRunning(minFrames = 6) {
  const g = window.game;
  if (!g?.started) return false;
  const frames = g.renderer.info.render.frame;
  const sim = g.simTime;
  if (!Number.isFinite(frames) || !Number.isFinite(sim) || frames < minFrames) return false;
  const state = window.__startGameProgress;
  if (!state) {
    window.__startGameProgress = { sim };
    return false;
  }
  if (sim <= state.sim) return false;
  window.__startGameProgress = { sim };
  return true;
}

/** Počká na běžící hru: `started`, rostoucí `simTime` a aspoň `minFrames` celkem vykreslených snímků. */
export async function waitGameProgress(page, { timeout = 60_000 * T, minFrames = 6, polling = 100 } = {}) {
  await page.evaluate(() => { window.__startGameProgress = null; });
  await page.waitForFunction(gameRunning, minFrames, { timeout, polling });
}

/** Jednou aktivuje Hrát/Pokračovat a čeká přímo na běžící hru. */
export async function startGame(page, { input = 'keyboard', timeout = 60_000 * T, buttonTimeout = timeout, ready = true, force = false, selector = '#start-btn:not(.hidden)' } = {}) {
  const button = page.locator(selector + ':enabled');
  if (input === 'touch') {
    // Playwright 1.56 při tap nečeká na plánované navigace.
    await button.tap({ timeout: buttonTimeout, force });
  } else if (input === 'mouse' || force) {
    await button.click({ noWaitAfter: true, timeout: buttonTimeout, force });
  } else {
    await button.press('Enter', { noWaitAfter: true, timeout: buttonTimeout });
  }
  if (ready) await waitGameProgress(page, { timeout });
  if (isNightlyScenario()) await checkQuality(page);
}

/**
 * Ověří a zapíše úroveň grafiky. Prohlížeč bez grafické karty začíná v nízké, jinou musí stránka dostat v `?quality=`.
 * Bez `wanted` platí úroveň z adresy; když v ní není, úroveň se jen zapíše.
 */
export async function checkQuality(page, wanted = new URL(page.url()).searchParams.get('quality')) {
  const actual = await page.evaluate(() => window.game.settings.quality);
  if (wanted && actual !== wanted) throw new Error(`Úroveň grafiky je ${actual}, čekala se ${wanted}`);
  console.log(`Úroveň grafiky: ${actual}`);
  return actual;
}
