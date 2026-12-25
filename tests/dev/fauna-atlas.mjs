import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/fauna-atlas';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.clock.setFixedTime(new Date('2026-12-15T11:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium'); url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 12, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.player.spawn(-706, 114);
    const level = g.terrain.waterLevelAt(-706, 78);
    g.rig.update = () => {
      g.camera.position.set(-706, level + 2.4, 66);
      g.camera.lookAt(-706, level + .9, 80);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach((el) => { el.style.visibility = 'hidden'; });
    await g.waitSim(1);
  });
  await page.waitForFunction(() => window.game.world.missingAround(-706, 114).missing === 0, null, { timeout: 120000 });

  const result = await page.evaluate(async () => {
    const g = window.game, sys = g.city.waterfowl;
    const target = sys.photoTargets.find((bird) => bird.id === 'swan');
    const winterSpecies = [...new Set(sys.photoTargets.map((bird) => bird.id))].sort();
    if (!target) return { target: null, winterSpecies };
    g.camera.position.set(target.x, target.y + 3, target.z - 10);
    g.camera.lookAt(target.x, target.y, target.z);
    g.photo.toggle();
    g.photo.shoot();
    g.photo.toggle();
    const saved = JSON.parse(localStorage.getItem('prague-life-save') ?? 'null');
    (await import('/src/i18n/index.ts')).setLanguage('cs');
    g.phone.toggle(true);
    document.querySelector('#phone [data-a="fauna-atlas"]')?.click();
    return {
      target: target.id,
      winterSpecies,
      recorded: g.faunaAtlas.has('swan'),
      saved: saved?.faunaAtlas,
      title: document.querySelector('#phone h2')?.textContent,
      found: [...document.querySelectorAll('#phone .fauna-card.found h3')].map((el) => el.textContent),
    };
  });
  assert.equal(result.target, 'swan', 'fotografovaný cíl musí být skutečně vykreslená labuť');
  assert.ok(result.winterSpecies.includes('gull') && result.winterSpecies.includes('cormorant'), 'zimní Vltava má zimní racky i kormorány');
  assert.equal(result.recorded, true, 'snímek zaznamená druh v atlasu');
  assert.deepEqual(result.saved, ['swan'], 'objev se ihned uloží do herního savu');
  assert.match(result.title, /1\/5/, 'telefon ukazuje postup atlasu');
  assert.ok(result.found.includes('Labuť velká'), 'vyfocená karta je označená');
  await page.waitForTimeout(250); // ať doběhne bílý záblesk foťáku před snímkem UI
  await page.screenshot({ path: `${out}/atlas-cs.jpg` });

  const english = await page.evaluate(async () => {
    const g = window.game;
    g.setSettings({ ...g.settings, language: 'en' });
    return document.querySelector('#phone')?.textContent ?? '';
  });
  assert.match(english, /Mute swan/, 'atlas se po změně jazyka překládá');
  assert.match(english, /Photographed/, 'stav karty se také překládá');

  const summer = await page.evaluate(async () => {
    const g = window.game;
    g.phone.toggle(false);
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600;
    await g.waitSim(.5);
    return [...new Set(g.city.waterfowl.photoTargets.map((bird) => bird.id))];
  });
  assert.ok(!summer.includes('gull') && !summer.includes('cormorant'), 'letní záběr neodemyká druhy, které hra v létě nezobrazuje');
  const wrongPlace = await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 12, 15);
    g.rig.update = () => g.camera.position.set(0, 15, 600);
    await g.waitSim(.5);
    return { targets: g.city.waterfowl.photoTargets.length, accepted: g.faunaAtlas.photograph(g.camera) };
  });
  assert.equal(wrongPlace.targets, 0, 'mimo vltavská stanoviště se nevykresluje žádný kandidát');
  assert.equal(wrongPlace.accepted, false, 'mimo místo výskytu nelze pořídit záznam');
  assert.deepEqual(errors, [], `konzole bez chyb: ${errors.join(' | ')}`);
  console.log(JSON.stringify({ result, summer, consoleErrors: errors.length }));
} finally {
  await browser.close();
}
