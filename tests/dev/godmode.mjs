// Samostatná relace, pražské hodiny, bezpečný přesun a návrat bez změny běžné hry.
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';
const b = await launchBrowser();
try {
  console.log(describe(b));
  const p = await b.newPage({ viewport: { width: 900,height: 700 },locale:'cs-CZ' });
  p.setDefaultTimeout(180000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  await fixClock(p);
  const shots = process.env.GOD_SHOTS;
  if (shots) {
    mkdirSync(shots,{recursive:true});
    const main = new URL(process.env.MAIN_URL);
    main.searchParams.set('quality','low');
    await p.goto(main.href); await startGame(p);
    await clearWeather(p);
    await p.screenshot({path:shots+'/pred.jpg',quality:85});
  }
  url.searchParams.set('quality','low');
  url.searchParams.set('title','1');
  url.searchParams.set('lang','cs');
  await p.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded','1');
    localStorage.setItem('prague-life-save', JSON.stringify({
      v:5, pos:[10,20], money:731,
      jobs:{version:1, stats:{taxi:{completed:3, earned:540}, courier:{}}},
    }));
  });
  const activeTitle = () => p.locator('#loading.title-ready:not(.hidden)');
  const start = () => activeTitle().locator('#start-btn:not(.hidden)');
  const slot = key => p.evaluate(key => localStorage.getItem(key), key);
  const realKey = 'prague-life-save', godKey = 'prague-life-god-save';
  const selectMode = async id => {
    const title = activeTitle();
    const row = title.locator(`#title-modes [data-mode="${id}"]`);
    assert.equal(await row.getAttribute('aria-disabled'), 'false');
    await row.press('Enter');
    await title.locator('#title-launch-selected').click();
    if (await p.locator('dialog.title-switch[open]').isVisible()) {
      await p.locator('dialog.title-switch button.primary').click();
    }
    await p.waitForURL(u => u.searchParams.get('mode') === id && !u.searchParams.has('title'));
    await p.locator('#loading:not(.hidden)').waitFor({ state: 'hidden' });
    await waitGameProgress(p);
  };
  await p.goto(url.href); await checkRenderer(p);
  assert.equal(await start().textContent(), 'Pokračovat');
  assert.equal(await p.locator('#god-switch').count(), 0);
  const realSave = await slot(realKey);
  await selectMode('god');
  assert.equal(await p.locator('#new-btn').count(), 0);
  assert.equal(await slot(godKey), null, 'uložení běžné hry se nepoužilo pro Božský režim');
  assert.ok(await p.evaluate(() => game.player.godMode));
  const open = async () => {
    await p.locator('#loading:not(.hidden)').waitFor({ state: 'hidden' });
    await p.waitForFunction(() => window.game?.canTravel && !game.paused && !game.input.uiOpen);
    await p.keyboard.press('F2');
    await p.waitForSelector('#god-panel[open]');
  };
  await clearWeather(p);
  await open();
  await p.evaluate(() => game.setSettings({ ...game.settings, language: 'en' }));
  assert.equal(await p.locator('#god-panel legend').first().textContent(), 'Weather');
  assert.equal(await p.locator('#god-weather option[value="rain"]').textContent(), 'Rain');
  await p.evaluate(() => game.setSettings({ ...game.settings, language: 'cs' }));
  assert.equal(await p.locator('#god-panel legend').first().textContent(), 'Počasí');
  assert.equal(await p.locator('#god-weather option[value="rain"]').textContent(), 'Déšť');
  await p.selectOption('#god-weather', 'rain');
  await p.click('#god-weather-apply');
  await p.waitForFunction(() => window.game.city.weather.type === 'rain');
  assert.equal(await p.evaluate(() => window.game.city.weather.scenarioType), 'rain');
  if (shots) await p.screenshot({path:shots+'/po.jpg',quality:85});
  await p.fill('#god-date','2026-12-24T05:10');
  await p.click('#god-jump');
  await p.fill('#god-rate','0'); await p.locator('#god-rate').press('Tab');
  await p.click('#god-close');
  await p.waitForTimeout(500);
  assert.deepEqual(await p.evaluate(() => [game.time.live,game.time.format(),game.time.today.d,game.god.rate]),[false,'05:10',24,0]);
  assert.ok(await p.evaluate(() => game.save(true)));
  const savedGod = JSON.parse(await slot(godKey));
  assert.equal(savedGod.mode, 'god');
  assert.equal(savedGod.v, await p.evaluate(async () => (await import('/src/save/Save.ts')).SAVE_VERSION));
  assert.equal(savedGod.godClock.weather, 'rain');
  assert.equal(savedGod.jobs.version, 1);
  assert.equal(await slot(realKey), realSave);
  // Reload ruční hodiny nerozběhne. pagehide i beforeunload musí použít stejný slot.
  const savedGodTitle = new URL(p.url());
  savedGodTitle.searchParams.set('title', '1');
  await p.goto(savedGodTitle.href);
  await activeTitle().waitFor();
  assert.equal(await start().textContent(), 'Pokračovat');
  await startGame(p, { buttonTimeout: 30_000 });
  assert.deepEqual(await p.evaluate(() => [game.time.live,game.time.format(),game.god.rate]), [false,'05:10',0]);
  assert.equal(await p.evaluate(() => game.city.weather.scenarioType), 'rain');
  await open();
  await p.fill('#god-date','2026-06-21T05:10'); await p.click('#god-jump'); await p.click('#god-close');
  await p.waitForFunction(() => game.landmarks.group.getObjectByName('seasonal-market')?.visible === false);
  await open(); await p.fill('#god-date','2026-12-24T05:10'); await p.click('#god-jump');
  await p.fill('#god-rate','600'); await p.locator('#god-rate').press('Tab');
  await p.click('#god-close');
  await p.waitForFunction(() => game.time.minute !== 10);
  await p.waitForFunction(() => game.landmarks.group.getObjectByName('seasonal-market')?.visible === true);
  await open(); await p.selectOption('#god-place','vysehrad'); await p.click('#god-go');
  await p.waitForSelector('#god-panel:not([open])',{state:'attached'});
  const landing = await p.evaluate(() => ({z:game.player.pos.z, safe:!game.collision.inside(game.player.pos.x,game.player.pos.z,game.player.pos.y+0.5)}));
  console.log('Přistání:', landing); assert.ok(landing.z > 2400 && landing.safe);
  await open();
  // Z Vyšehradu zpět klikem do středu mapy (centrum Prahy).
  const map = p.locator('#god-panel canvas');
  await map.click();
  await p.waitForSelector('#god-panel:not([open])',{state:'attached'});
  assert.ok(await p.evaluate(() => Math.abs(game.player.pos.z) < 400));
  await open(); await p.click('#god-camera');
  await p.waitForSelector('#god-camera-view');
  const cameraY = await p.evaluate(() => game.camera.position.y);
  await p.keyboard.down('e');
  try {
    await p.waitForFunction(y => game.camera.position.y > y + 1, cameraY, { timeout: 10_000 });
  } finally { await p.keyboard.up('e'); }
  await p.click('#god-camera-view .fly-close');
  await open(); await p.click('#god-live');
  assert.equal(await p.evaluate(() => game.city.weather.scenarioType), null);
  assert.ok(await p.evaluate(() => game.time.live && Math.abs(Date.now()-1000*game.time.abs)<2000));
  await p.click('#god-leave');
  await p.waitForFunction(() => document.querySelector('.title-kicker')?.textContent === 'Real life mode');
  assert.equal(await slot(realKey), realSave);
  assert.equal(JSON.parse(await slot(godKey)).mode, 'god');
  await startGame(p, { buttonTimeout: 30_000 });
  assert.deepEqual(await p.evaluate(() => [game.player.godMode, game.time.live, game.economy.money, game.missions.taxiStats.completed]), [false,true,731,3]);
  assert.ok(await p.evaluate(() => game.save(true)));
  const savedReal = JSON.parse(await slot(realKey));
  assert.equal(savedReal.mode, undefined);
  assert.equal(savedReal.v, await p.evaluate(async () => (await import('/src/save/Save.ts')).SAVE_VERSION));
  assert.deepEqual(savedReal.jobs.stats.taxi, {completed:3, earned:540, lastStars:0});

  // Nastavení přepne do titulní nabídky druhé relace; titul zpět z pauzy po smazání nesmí slot obnovit.
  await p.evaluate(() => game.openSettings());
  await p.locator('#settings [data-act="mode"]').click();
  await p.waitForFunction(() => document.querySelector('.title-kicker')?.textContent === 'Božský režim');
  assert.equal(await start().textContent(), 'Pokračovat');
  await startGame(p, { buttonTimeout: 30_000 });
  const beforeDelete = await slot(realKey);
  await p.evaluate(() => { game.phone.act('resetYes'); game.setPaused(true); });
  await p.locator('#pause [data-act="title"]').click();
  await activeTitle().waitFor();
  assert.equal(await p.locator('#loading.title-parked .title-kicker').textContent(), 'Božský režim');
  assert.equal(await start().textContent(), 'Spustit');
  assert.equal(await slot(godKey), null);
  assert.equal(await slot(realKey), beforeDelete);
  await selectMode('real-life');
  assert.deepEqual(await p.evaluate(() => [game.player.godMode, game.missions.taxiStats.completed]), [false,3]);
  // Přímé přepnutí z rozehrané relace funguje i po výmazu jejího slotu.
  await p.evaluate(() => { game.phone.act('resetYes'); game.openSettings(); });
  await p.locator('#settings [data-act="mode"]').click();
  await p.waitForFunction(() => document.querySelector('.title-kicker')?.textContent === 'Božský režim');
  assert.equal(await start().textContent(), 'Spustit');
  assert.equal(await slot(realKey), null);
  assert.equal(await slot(godKey), null);
  assert.deepEqual(errors,[]);
  console.log('Čas, Vyšehrad, kamera a oddělení slotů: OK');
} finally { await b.close(); }
