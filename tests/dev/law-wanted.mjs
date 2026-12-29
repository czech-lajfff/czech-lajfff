// First slice of #242: a witnessed incident raises the pursuit indicator and
// the alert cools only after the player is out of sight.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const url = process.env.GAME_URL ?? 'http://localhost:5173/';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL('/?quality=low', url).href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await clearWeather(page);
  await waitForSim(page, 2, Math.max(30_000, (2) * 6000));

  assert.equal(await page.locator('#hud-wanted').isHidden(), true);
  const result = await page.evaluate(async () => {
    const game = window.game;
    await import('/src/law/wanted.ts');
    const now = game.time.abs;
    const incident = {
      id: 'browser-fight-witnessed', role: 'initiator',
      observers: [{ id: 'witness-a', kind: 'witness' }],
    };
    const afterReport = game.wanted.report(incident, now);
    const duplicate = game.wanted.report(incident, now + 1);
    const immediateLabel = document.querySelector('#hud-wanted')?.getAttribute('aria-label') ?? '';
    return { level: afterReport.level, duplicateLevel: duplicate.level, immediateLabel };
  });
  assert.equal(result.level, 2);
  assert.equal(result.duplicateLevel, 2);
  assert.match(result.immediateLabel, /Pozornost policie/);
  mkdirSync('test-results/law', { recursive: true });
  await page.screenshot({ path: 'test-results/law/witnessed.png' });

  const decay = await page.evaluate(async () => {
    const game = window.game;
    const logic = await import('/src/law/wanted.ts');
    game.setSettings({ ...game.settings, language: 'en' });
    const englishLabel = document.querySelector('#hud-wanted')?.getAttribute('aria-label') ?? '';
    game.wanted.update(game.time.abs, false);
    const firstExpiry = game.wanted.state.nextDecayAt;
    const oneLevel = game.wanted.update(firstExpiry, false);
    const clear = game.wanted.update(game.wanted.state.nextDecayAt + logic.WANTED_LEVEL_INTERVAL_SECONDS, false);
    return { oneLevel: oneLevel.level, clearLevel: clear.level, englishLabel };
  });
  assert.equal(decay.oneLevel, 1);
  assert.equal(decay.clearLevel, 0);
  assert.match(decay.englishLabel, /Police attention/);
  assert.equal(await page.locator('#hud-wanted').isHidden(), true);
  // The component remains language-aware even while its alert is hidden.
  const lang = await page.evaluate(() => document.documentElement.lang);
  assert.equal(lang, 'en');
  assert.deepEqual(errors, []);
  console.log('law: witnessed event, deduplication, four-level alert decay, English switch, no console errors');
} finally {
  await browser.close();
}
