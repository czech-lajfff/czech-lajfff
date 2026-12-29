// Hlídka přivolaná k rvačce stupně 2, omluva, soud, vězení na Pankráci, hry v cele a propuštění (#242).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { checkQuality, clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { setDrawing } from '../lib/drawing.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const quality = process.env.LAW_QUALITY ?? 'low';
const output = process.env.LAW_SHOT_DIR ?? 'test-results/law';
mkdirSync(output, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Při čekání se jen počítá, kreslí se pro snímky (softwarové WebGL by celý scénář protáhlo na desítky minut).
  const shot = async name => {
    await setDrawing(page, true);
    await page.screenshot({ path: join(output, name) });
    await setDrawing(page, false);
  };
  // Dialog simulaci zastaví, `game.waitSim` by na ni čekal donekonečna.
  const wait = async s => {
    const until = await page.evaluate(n => game.simTime + n, s);
    await page.waitForFunction(t => game.simTime >= t || game.hud.dialogOpen, until, { timeout: 240000 });
  };
  await fixClock(page);
  await page.goto(new URL(`/?quality=${quality}&lang=cs`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await checkQuality(page, quality);
  await clearWeather(page);
  await page.waitForFunction(() => !!game.roads.graph, null, { timeout: 240000 });
  await waitForSim(page, 4, 60_000);
  await setDrawing(page, false);

  // Softwarové WebGL běží mnohem pomaleji než hodiny: menší okno a lidé, kteří hráče stále vidí, ať pátrání nevychladne.
  await page.setViewportSize({ width: 480, height: 270 });
  // Přivolaná hlídka stupně 2 přijde, vyzve hráče a po vzdání se nabídne pokutu i omluvu.
  await page.evaluate(() => {
    game.setSettings({ ...game.settings, streetFights: true });
    window.realWatched = game.peds.watched;
    game.peds.watched = () => true;
    game.wanted.report({ id: 'soud-1', role: 'initiator', kind: 'brawl', called: true, observers: [{ id: 'a', kind: 'witness' }] }, game.time.abs - 200);
  });
  assert.equal(await page.evaluate(() => game.wanted.state.level), 2);
  const seen = new Set();
  for (let i = 0; i < 160 && !(await page.evaluate(() => game.hud.dialogOpen)); i++) {
    await wait(0.5);
    const now = await page.evaluate(() => { const o = game.scene.getObjectByName('arrest-patrol'), p = game.player.pos;
      return `${game.arrestPatrol.serialize().phase} ${o ? Math.round(Math.hypot(o.position.x - p.x, o.position.z - p.z) / 10) * 10 : '-'} m, stupeň ${game.wanted.state.level}`; });
    if (!seen.has(now)) { seen.add(now); console.log(`${(i + 1) / 2} s: ${now}`); }
    if (await page.evaluate(() => !!game.offers.find(o => o.label === 'Zastavit a mluvit s hlídkou') && !window.asked)) {
      await page.evaluate(() => { window.asked = true; });
      await page.setViewportSize({ width: 1280, height: 720 });
      await wait(0.1);
      await shot('hlidka-vyzva.png');
      await page.keyboard.press('e');
    }
  }
  assert.equal(await page.evaluate(() => !!game.scene.getObjectByName('arrest-patrol-partner')), true, 'hlídka má dva strážníky');
  assert.equal(await page.evaluate(() => game.custody.currentState.active?.stage), 'street', 'stupeň 2 se řeší na ulici');
  await shot('pokuta-na-miste.png');
  await page.evaluate(() => { game.peds.watched = window.realWatched; });
  await page.getByRole('button', { name: /Omluvit se/ }).click();
  await page.getByRole('button', { name: /Rozumím|Souhlasit a zaplatit/ }).first().click();
  assert.equal(await page.evaluate(() => game.custody.currentState.active), null);
  assert.equal(await page.evaluate(() => game.wanted.state.level), 0, 'vyřízený případ ukončí pátrání');

  // Skutek v podmínce: cela, soud, vězení.
  await page.evaluate(() => {
    const c = game.custody;
    c.state = { ...c.state, revision: c.state.revision + 1, probationUntil: Date.now() + 1e9 };
    c.reportStreetFight({ wantedLevel: 4, severity: 'serious', role: 'initiator', offence: 'brawl' });
  });
  await page.waitForFunction(() => !!game.custody.currentState.active?.stationId, null, { timeout: 60000 });
  await page.evaluate(() => game.custody.update(120));
  await page.waitForFunction(() => game.interiors.current?.type === 'police-station' && !game.fading, null, { timeout: 60000 });
  await page.evaluate(() => { game.custody.currentState.active.releaseAt = Date.now() - 1; });
  await page.getByRole('button', { name: 'Nastoupit trest' }).waitFor({ timeout: 30000 });
  await shot('soud.png');
  await page.getByRole('button', { name: 'Nastoupit trest' }).click();
  await page.waitForFunction(() => game.interiors.current?.type === 'prison' && !game.fading, null, { timeout: 60000 });
  await wait(1);
  await shot('veznice-cela.png');

  // Kostky přes klávesnici, potom práce zkrátí trest.
  const press = async (key, name) => { await page.keyboard.press(key); await page.getByRole('button', { name }).first().waitFor({ timeout: 60000 }); };
  await press('f', 'Kostky se spoluvězněm');
  await page.getByRole('button', { name: 'Ťukání na zeď' }).click();
  await shot('tukani-na-zed.png');
  await page.keyboard.press('Escape');
  // Dialog zavře až další snímek; `wait` by se při otevřeném dialogu vrátil hned a F by přišlo moc brzy.
  await page.waitForFunction(() => !game.hud.dialogOpen, null, { timeout: 60000 });
  await wait(0.3);
  const before = await page.evaluate(() => game.custody.currentState.active.releaseAt);
  await press('f', 'Balit krabice na čas');
  await page.getByRole('button', { name: 'Balit krabice na čas' }).click();
  for (const spot of await page.evaluate(() => game.custody.cellPlace.spots)) {
    await page.evaluate(({ x, z }) => { game.player.pos.x = x; game.player.pos.z = z; game.player.sync(); }, spot);
    await page.waitForFunction(() => game.offers.some(o => o.label === 'Zabalit krabici'), null, { timeout: 60000 });
    await page.keyboard.press('e');
    await wait(0.2);
  }
  await wait(0.5);
  assert.ok(await page.evaluate(() => game.custody.currentState.active.releaseAt) < before - 60_000, 'práce zkrátí trest');
  await page.evaluate(() => { game.player.pos.x = 0; game.player.pos.z = 5; game.player.heading = game.rig.yaw = 0; game.player.sync(); game.rig.snap(); });
  await wait(0.5);
  await shot('veznice-dvur.png');

  // Trest přežije načtení a po odpykání se brána otevře.
  await page.evaluate(() => game.save());
  await page.reload();
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started && game.interiors.current?.type === 'prison' && !game.fading, null, { timeout: 240000 });
  await setDrawing(page, false);
  await page.evaluate(() => { game.custody.currentState.active.releaseAt = Date.now() - 1; });
  await wait(0.5);
  assert.equal(await page.evaluate(() => game.custody.isImprisoned), false);
  assert.equal(await page.evaluate(() => game.law.record.clean), false, 'po vězení zůstává záznam');
  await page.evaluate(() => { game.player.pos.x = 0; game.player.pos.z = 9; game.player.sync(); });
  await page.waitForFunction(() => document.querySelector('#hud-prompt')?.textContent?.includes('Odejít na svobodu'), null, { timeout: 60000 });
  await page.keyboard.press('e');
  await page.waitForFunction(() => game.outdoors && !game.fading, null, { timeout: 60000 });
  await wait(2);
  assert.equal(await page.evaluate(() => { const p = game.player.pos; return game.collision.inside(p.x, p.z, p.y + 0.5); }), false, 'hráč vyjde před věznici, ne do zdi');
  await shot('pred-veznici.png');
  assert.deepEqual(errors, []);
  console.log('law-court: hlídka, omluva, soud, vězení, hry v cele, načtení a propuštění bez chyb konzole');
} finally { await browser.close(); }
