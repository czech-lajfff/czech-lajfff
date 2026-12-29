import { setupBrawl } from '../lib/brawl-setup.mjs';
// Playable slice of #242: opt-in fists, witness reactions, role-aware attention,
// escape by breaking sight, and persistence of the wanted state.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const url = process.env.GAME_URL ?? 'http://localhost:5173/';
const shot = process.env.BRAWL_SHOT ?? 'test-results/brawl/witnessed.png';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  await fixClock(page);
  await page.goto(new URL('/?quality=low', url).href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await clearWeather(page);
  await page.evaluate(async () => {
    window.game.peds.density = 1;
    await window.game.waitSim(8);
  });

  assert.equal(await page.evaluate(() => window.game.settings.streetFights), false, 'street fights are off by default');
  await page.evaluate(() => window.game.openSettings());
  const toggle = page.locator('[data-toggle="streetFights"]');
  await toggle.waitFor({ state: 'visible' });
  assert.equal(await toggle.isChecked(), false, 'settings UI exposes the off-by-default toggle');
  await page.locator('#settings [data-act="close"]').click();

  const setup = await setupBrawl(page);
  assert.equal(setup.ok, true, `could not place a visible fight and witness: ${JSON.stringify(setup)}`);
  await waitForSim(page, 0.25, Math.max(30_000, (0.25) * 6000));
  assert.doesNotMatch(await page.locator('#hud-prompt').textContent(), /Udeřit pěstí/,
    'disabled setting offers no street attack');
  await page.keyboard.press('f');
  await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000));
  assert.equal(await page.evaluate(() => window.game.peds.fight), null, 'disabled setting cannot start a fight');
  assert.equal(await page.evaluate(() => window.game.wanted.state.level), 0, 'disabled setting creates no wanted alert');

  // The live setting UI is the switch used in normal play; enable it after confirming there is no attack prompt.
  await page.evaluate(() => window.game.openSettings());
  const switchAgain = page.locator('[data-toggle="streetFights"]');
  assert.equal(await switchAgain.isChecked(), false);
  await switchAgain.check();
  assert.equal(await page.evaluate(() => window.game.settings.streetFights), true);
  await page.locator('#settings [data-act="close"]').click();
  await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000));
  assert.match(await page.locator('#hud-prompt').textContent(), /Udeřit pěstí/);

  await page.keyboard.press('f');
  await waitForSim(page, 0.18, Math.max(30_000, (0.18) * 6000));
  const event = await page.evaluate(() => {
    const g = window.game, fight = g.peds.fight;
    const save = JSON.parse(localStorage.getItem('prague-life-save') ?? 'null');
    return {
      role: fight?.role,
      level: g.wanted.state.level,
      watched: g.wanted.state.watched,
      witnessCount: g.peds.witnessIds.size,
      phones: g.peds.view.phones.count,
      savedLevel: save?.wanted?.level,
      saveHasIncident: save?.wanted?.incidentIds?.includes(fight?.id),
    };
  });
  assert.equal(event.role, 'initiator', 'the actual first punch is attributed to the initiator');
  assert.ok(event.level >= 1, 'an observed fight raises police attention');
  assert.ok(event.witnessCount > 0, 'visible pedestrians become active witnesses');
  assert.ok(event.phones > 0, 'at least one bystander calls or films');
  assert.equal(event.savedLevel, event.level, 'the incident is written to the save immediately');
  assert.equal(event.saveHasIncident, true, 'the saved wanted state retains the incident id');
  assert.equal(await page.locator('#hud-fight').isVisible(), true);
  assert.match(await page.locator('#hud-fight').textContent(), /Útok z tvé strany/);

  mkdirSync(dirname(shot), { recursive: true });
  await page.screenshot({ path: shot });

  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  assert.match(await page.locator('#hud-fight').textContent(), /You started it/);
  await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000)); // nabídka kláves se překreslí s dalším snímkem
  assert.match(await page.locator('#hud-prompt').textContent(), /Punch/);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));

  const escape = await page.evaluate(async () => {
    const g = window.game, fight = g.peds.fight;
    const before = g.wanted.state.level;
    const target = fight.target;
    g.player.spawn(target.x + 60, target.z + 60, 0);
    await g.waitSim(0.35);
    return { ended: !g.peds.fight, before, after: g.wanted.state.level, watched: g.wanted.state.watched,
      nextDecayAt: g.wanted.state.nextDecayAt, now: g.time.abs };
  });
  assert.equal(escape.ended, true, 'distance breaks the physical encounter');
  assert.equal(escape.after, escape.before, 'escaping does not erase the alert');
  assert.equal(escape.watched, false, 'the alert changes to out of sight');
  assert.ok(escape.nextDecayAt > escape.now, 'the out-of-sight grace period remains active');
  const cooled = await page.evaluate(() => {
    const g = window.game;
    return g.wanted.update(g.wanted.state.nextDecayAt, false).level;
  });
  assert.equal(cooled, Math.max(0, escape.before - 1));

  const defence = await page.evaluate(() => {
    const g = window.game;
    const target = g.peds.peds.find(p => p.brawlEligible && !p.dog && !p.xing && !p.favourStep);
    if (!target) return null;
    target.assertive = true; target.defensiveFightUsed = false; target.reaction = undefined; target.phone = false; target.fightPose = undefined;
    g.player.spawn(target.x - 0.5, target.z, 0);
    g.player.speed = 5.2;
    // This is the same rare sprint-collision path called at the end of every pedestrian update.
    g.peds.tryStartDefensiveFight();
    return { role: g.peds.fight?.role, text: document.querySelector('#hud-fight-role')?.textContent ?? '' };
  });
  assert.equal(defence?.role, 'defender');
  assert.match(defence?.text ?? '', /Bráníš se/);
  await page.evaluate(() => { window.game.player.stamina = 1; });
  await waitForSim(page, 0.1, 30_000);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('f');
    if (i < 2) await waitForSim(page, 0.9, Math.max(30_000, (0.9) * 6000));
  }
  await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
  const down = await page.evaluate(() => {
    const fight = window.game.peds.fight;
    return { mode: fight?.mode, state: fight?.target.state, level: window.game.wanted.state.level };
  });
  assert.equal(down.mode, 'down', 'a depleted opponent enters a brief, non-lethal fall');
  assert.equal(down.state, 11, 'the opponent is visibly down rather than removed');
  await waitForSim(page, 3.1, Math.max(30_000, (3.1) * 6000));
  assert.equal(await page.evaluate(() => window.game.peds.fight), null, 'the opponent gets up and leaves');

  assert.deepEqual(errors, []);
  console.log('brawl: default-off setting, fist/guard UI, witness phone reactions, initiator/defender roles, saved alert, escape/cooling, non-lethal fall/recovery; no console errors');
} finally {
  await browser.close();
}
