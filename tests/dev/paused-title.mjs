import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';

const out = process.env.OUT ?? '/tmp/paused-title';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true, allowContextLoss: true });

async function enter(page) {
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { input: 'mouse', timeout: 120_000 });
  await page.evaluate(() => { window.startedGame = window.game; });
}

async function park(page) {
  if (await page.evaluate(() => !!window.game.touch)) {
    await page.locator('#touch [data-touch="pause"]').tap();
  } else {
    await page.keyboard.press('Escape');
  }
  await page.locator('#pause [data-act="title"]').click();
  await page.locator('#loading.title-parked').waitFor();
}

const state = page => page.evaluate(async () => {
  const g = window.game;
  const { checkSlot } = await import('/src/save/saveGuard.ts');
  return {
    active: g.atTitle, same: g === window.startedGame, sim: g.simTime, frame: g.renderer.info.render.frame,
    position: g.player.pos.toArray(), time: g.time.abs, energy: g.energy.level,
    paused: g.paused, save: checkSlot().raw, versionSuspended: g.versionNotice?.suspended,
    weatherSuspended: g.city.weatherSuspended, hud: document.querySelector('#hud').classList.contains('hidden'),
  };
});

async function backToCity(page, back = false) {
  if (back) await page.evaluate(() => history.back());
  else await page.locator('#loading #start-btn').click();
  await page.locator('#loading.title-parked').waitFor({ state: 'detached' });
  await waitGameProgress(page);
}

async function collect(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  return { ...await cdp.send('Runtime.getHeapUsage'), ...await cdp.send('Memory.getDOMCounters') };
}

try {
  const context = await browser.newContext({
    viewport: { width: 960, height: 640 }, reducedMotion: 'reduce', timezoneId: 'America/New_York',
  });
  const page = await context.newPage();
  const errors = [];
  const loads = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.push(r.url()); });
  await enter(page);
  let polls = 0;
  await page.route('**/version.json', r => {
    polls++;
    return r.fulfill({ json: {} });
  });
  const versionRead = page.waitForResponse(r => r.url().endsWith('/version.json'));
  await page.evaluate(() => window.game.startVersionNotice(250));
  await versionRead;
  await page.keyboard.press('Escape');
  await page.locator('#pause [data-act="title"]').waitFor();
  await page.evaluate(() => {
    window.originalSave = window.game.save;
    window.game.save = () => false;
  });
  await page.locator('#pause [data-act="title"]').click();
  const failure = await state(page);
  assert.ok(failure.paused && !failure.active);
  assert.equal(await page.locator('dialog.title-switch[open]').count(), 0);
  await page.getByText('Postup se neuložil.', { exact: false }).first().waitFor({ state: 'attached' });
  await page.evaluate(() => { window.game.save = window.originalSave; delete window.originalSave; });
  await page.locator('#pause [data-act="title"]').click();
  await page.locator('#loading.title-parked').waitFor();

  const parked = await state(page);
  assert.ok(parked.active && parked.versionSuspended && parked.weatherSuspended && parked.hud && parked.save);
  const savedAt = new Date(JSON.parse(parked.save).savedAt);
  const savedTime = (timeZone) => new Intl.DateTimeFormat('cs-CZ', {
    dateStyle: 'medium', timeStyle: 'short', timeZone,
  }).format(savedAt);
  const saveLabel = await page.locator('.title-save-info').innerText();
  assert.ok(saveLabel.endsWith(savedTime('Europe/Prague')));
  assert.equal(saveLabel.includes(savedTime('America/New_York')), false);
  const parkedPolls = polls;
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
  });
  await page.waitForTimeout(1400);
  assert.deepEqual(await state(page), parked);
  assert.equal(polls, parkedPolls);
  await page.screenshot({ path: out + '/menu-pocitac-cs.png' });
  await page.locator('#title-modes [data-mode="god"]').click();
  await page.locator('#title-launch-selected').click();
  await page.getByText('Postup je uložený. Stránka se znovu načte.', { exact: true }).waitFor();
  await page.screenshot({ path: out + '/zmena-rezimu-pocitac-cs.png' });
  await page.getByText('Zůstat v nabídce', { exact: true }).click();
  await backToCity(page, true);
  const resumed = await state(page);
  assert.ok(resumed.same && !resumed.active && !resumed.versionSuspended && !resumed.weatherSuspended && !resumed.hud);
  assert.ok(resumed.time > parked.time, 'skutečný čas se po návratu srovná');
  assert.ok(Math.abs(resumed.energy - parked.energy) < .1, 'energie nedostane skok za dobu v nabídce');

  // Navrácení z historie musí stejně jako tlačítko vstoupit do bezpečně uložené nabídky.
  await page.evaluate(() => history.forward());
  await page.locator('#loading.title-parked').waitFor();
  await backToCity(page);

  const cdp = await context.newCDPSession(page);
  await waitGameProgress(page);
  const before = await collect(cdp);
  const samples = [];
  for (let i = 0; i < 10; i++) {
    await park(page);
    const held = await state(page);
    await backToCity(page, i % 2 === 0);
    const running = await state(page);
    assert.ok(running.same && !running.paused && running.sim > held.sim);
    samples.push(await collect(cdp));
    console.log(`návrat ${i + 1}/10`);
  }
  assert.equal(loads.length, 1, JSON.stringify(loads));
  const memory = { before, samples };
  writeFileSync(out + '/pamet.json', JSON.stringify(memory, null, 2));
  assert.ok(samples.at(-1).jsEventListeners <= samples[1].jsEventListeners + 10, 'posluchače se po každém návratu nehromadí');
  assert.ok(samples.at(-1).usedSize <= samples[1].usedSize * 1.10, 'JS heap nenarostl po zahřátí o více než 10 %');

  await park(page);
  const dump = await state(page);
  page.once('dialog', d => d.accept());
  await page.locator('[aria-controls="title-more-actions"]').click();
  await page.getByText('Smazat uložený postup', { exact: true }).click();
  const deleted = await state(page);
  assert.equal(deleted.save, null);
  await page.locator('#title-modes [data-mode="god"]').click();
  await page.locator('#title-launch-selected').click();
  await page.getByText('Při změně režimu se stránka znovu načte.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Postup je uložený. Stránka se znovu načte.', { exact: true }).count(), 0);
  await page.getByText('Zůstat v nabídce', { exact: true }).click();
  await page.locator('#title-modes [data-mode="real-life"]').click();
  const pageLoaded = page.waitForEvent('domcontentloaded');
  await page.locator('#loading #start-btn').click();
  await pageLoaded;
  await page.waitForFunction(() => window.game && !window.startedGame, null, { timeout: 120_000 });
  assert.equal(await page.evaluate(saved => Object.values(localStorage).includes(saved), dump.save), false);
  assert.deepEqual(errors, []);
  await context.close();

  const mobile = await browser.newContext({ viewport: { width: 320, height: 640 }, screen: { width: 320, height: 640 },
    isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const phone = await mobile.newPage();
  await enter(phone);
  await park(phone);
  await phone.locator('#settings-btn').tap();
  const settings = phone.locator('.settings-panel');
  await settings.locator('[data-quality="medium"]').click();
  assert.notEqual(await phone.evaluate(() => window.game.settings.quality), 'low');
  await settings.locator('[data-quality="low"]').click();
  await settings.locator('#set-action').selectOption('KeyW');
  await settings.locator('#set-key').selectOption('KeyY');
  assert.equal(await phone.evaluate(() => window.game.settings.bindings.KeyW), 'KeyY');
  await settings.locator('[data-act="close"]').click();
  await phone.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const layout = await phone.locator('#loading .loading-inner').evaluate(el => ({
    width: el.clientWidth, content: el.scrollWidth, viewport: innerWidth, actual: parseFloat(getComputedStyle(document.documentElement).fontSize),
  }));
  assert.ok(layout.actual >= 30 && layout.content <= layout.width + 1, JSON.stringify(layout));
  await phone.screenshot({ path: out + '/menu-mobil-200-cs.png' });
  await phone.locator('[aria-controls="title-more-actions"]').tap();
  await phone.locator('#lang-switch [data-lang="en"]').tap();
  await phone.waitForFunction(() => document.documentElement.lang === 'en');
  await phone.locator('#title-modes [data-mode="god"]').tap();
  await phone.locator('#title-launch-selected').click();
  const confirmation = phone.locator('dialog.title-switch[open]');
  await confirmation.waitFor();
  await phone.getByText('Your progress is saved. The page will reload.', { exact: true }).waitFor();
  await phone.waitForTimeout(500); // během krátkého zvýraznění dotyku by screenshot překryl text
  await phone.screenshot({ path: out + '/zmena-rezimu-mobil-200-en.png' });
  await phone.getByText('Stay in the menu', { exact: true }).tap();
  await confirmation.waitFor({ state: 'hidden' });
  assert.ok((await state(phone)).same);
  await phone.locator('#title-modes [data-mode="god"]').tap();
  await phone.locator('#title-launch-selected').click();
  const modeLoad = phone.waitForEvent('domcontentloaded');
  await phone.getByText('Switch mode', { exact: true }).tap();
  await modeLoad;
  assert.equal(new URL(phone.url()).searchParams.get('mode'), 'god');
  await mobile.close();

  const loss = await browser.newPage({ viewport: { width: 960, height: 640 }, reducedMotion: 'reduce' });
  await enter(loss);
  await park(loss);
  const beforeCrash = await state(loss);
  await loss.locator('#title-modes [data-mode="god"]').click();
  await loss.locator('#title-launch-selected').click();
  await loss.locator('dialog.title-switch[open]').waitFor();
  await loss.evaluate(() => window.game.renderer.forceContextLoss());
  await loss.locator('#crash:not(.hidden)').waitFor();
  await loss.locator('#loading.title-parked').waitFor({ state: 'detached' });
  assert.equal((await state(loss)).save, beforeCrash.save, 'ztráta kontextu nepřepisuje naposledy uložený slot');
  assert.equal(await loss.locator('dialog.title-switch[open]').count(), 0);
  await loss.close();

  const first = await browser.newPage({ viewport: { width: 960, height: 640 }, reducedMotion: 'reduce' });
  const firstUrl = gameUrl({ title: true });
  firstUrl.searchParams.set('quality', 'low');
  await first.goto(firstUrl.href);
  await first.locator('#loading.title-ready #title-modes [data-mode="god"]').click({ timeout: 120_000 });
  assert.equal(first.url(), firstUrl.href);
  await first.locator('#title-launch-selected').click();
  await first.waitForURL(u => u.searchParams.get('mode') === 'god', { timeout: 15_000 });
  assert.equal(await first.locator('dialog.title-switch[open]').count(), 0);
  console.log('Uložení i chyba, text po smazání, přerušení dotazů, skutečný čas, historie, 10 návratů, mobil 200 %, výběr při prvním spuštění, změna režimu a ztráta WebGL prošly.');
} finally {
  await browser.close();
}
