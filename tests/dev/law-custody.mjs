// Police custody, OSM station choice, the cell interior, legal outcome and durable old-save protection.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = resolve(process.env.LAW_SHOT_DIR ?? 'test-results/law');
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('lang', 'cs');

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await fixClock(page, [2026, 12, 18, 11]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300_000 });
  await clearWeather(page);
  await page.waitForFunction(() => window.game?.started && window.game.custody, null, { timeout: 300_000 });
  await page.evaluate(async () => { await window.game.roads.ready; });

  const beforeSave = await page.evaluate(() => {
    const g = window.game;
    if (!g.save()) throw new Error('Výchozí pozici se nepodařilo uložit.');
    document.querySelectorAll('#hud-notify .notify').forEach(node => node.remove());
    return localStorage.getItem('prague-life-save');
  });
  assert.ok(beforeSave, 'musí existovat výchozí pozice pro zkoušku návratu do staršího savu');
  await page.screenshot({ path: join(out, 'pred-zajistenim.png') });

  const start = await page.evaluate(async () => {
    const g = window.game;
    const services = await g.loadServices();
    const { nearestPoliceSite } = await import('/src/law/custodyLogic.ts');
    const nearest = nearestPoliceSite(services?.sites ?? [], { x: g.player.pos.x, z: g.player.pos.z });
    if (!nearest) throw new Error('OSM katalog neobsahuje policejní služebnu.');
    return { stationId: nearest.id, start: [g.player.pos.x, g.player.pos.z] };
  });

  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(async ({ stationId }) => {
    const g = window.game, services = await g.loadServices();
    const site = services?.sites.find(s => s.id === stationId);
    if (!site) return false;
    g.player.spawn(site.door[0], site.door[1], 0);
    g.offers.length = 0;
    g.custody.update(0);
    const { t } = await import('/src/i18n/index.ts');
    const entry = g.offers.find(o => o.label === t('law.enterStation'));
    if (!entry) return false;
    entry.action();
    return true;
  }, { stationId: start.stationId }), true, 'hráč musí mít běžnou interakci E u skutečné služebny OSM');
  await page.waitForFunction(() => window.game.interiors.current?.type === 'police-station' && !window.game.fading,
    null, { timeout: 30_000 });
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(-4.8, 4, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.firstPerson = true;
    g.rig.yaw = Math.atan2(4.8, -2.7);
    g.rig.pitch = 0.02;
    g.rig.snap();
    document.querySelectorAll('#hud-notify .notify').forEach(node => node.remove());
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, 'sluzebna-hala.png') });
  await page.evaluate(async ({ x, z }) => {
    const g = window.game;
    await g.interiors.exit();
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, { x: start.start[0], z: start.start[1] });
  await page.waitForFunction(() => window.game.outdoors && !window.game.fading, null, { timeout: 30_000 });

  const accepted = await page.evaluate(() => window.game.custody.reportStreetFight({ wantedLevel: 4, severity: 'serious' }));
  assert.equal(accepted, true, 'nejvyšší stupeň hledanosti má zahájit zajištění');
  assert.equal(await page.evaluate(() => window.game.player.mode), 'cutscene',
    'po přijetí zajištění hráč ihned ztratí možnost odejít během přípravy převozu');
  assert.equal(await page.evaluate(() => window.game.paused), false,
    'ztráta ukazatele při zajištění nesmí otevřít pauzu a skrýt převoz');

  await page.waitForFunction(() => window.game.custody.currentState.active?.stationId, null, { timeout: 60_000 });
  assert.equal(await page.evaluate(() => window.game.custody.currentState.active.stationId), start.stationId,
    'převoz musí cílit na nejbližší skutečnou služebnu z katalogu OSM');
  await page.waitForFunction(() => !!window.game.scene.getObjectByName('police-custody-vehicle'), null, { timeout: 20_000 });
  assert.ok(await page.evaluate(() => {
    const root = window.game.scene.getObjectByName('police-custody-vehicle');
    return !!root?.getObjectByName('police-light-red') && !!root?.getObjectByName('police-light-blue');
  }), 'převoz má ve scéně viditelný služební vůz s majáky');
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    document.querySelectorAll('#hud-notify .notify').forEach(node => node.remove());
    if (window.game.pauseMenu.open) window.game.setPaused(false);
  });
  await page.screenshot({ path: join(out, 'prevoz-sluzebnim-vozem.png') });
  // The cutscene follows the real road graph; fast-forward it here rather than waiting for the montage.
  await page.evaluate(() => window.game.custody.update(120));
  await page.waitForFunction(() => window.game.interiors.current?.type === 'police-station' &&
    window.game.custody.currentState.active?.stage === 'detained' && !window.game.fading, null, { timeout: 60_000 });
  await page.waitForFunction(() => document.getElementById('stream-status')?.hidden, null, { timeout: 30_000 });
  assert.equal(await page.locator('#stream-status').isHidden(), true,
    'stav načítání okolí nesmí v cele překrýt zbývající dobu zajištění');

  const cell = await page.evaluate(() => {
    const g = window.game, scene = g.interiors.scene, room = g.player.collision.room;
    return {
      type: g.interiors.current?.type,
      hasHall: !!scene?.getObjectByName('police-station-shell'),
      hasCounter: !!scene?.getObjectByName('police-counter'),
      hasGate: !!scene?.getObjectByName('police-cell-gate'),
      hasWindowBars: !!scene?.getObjectByName('police-cell-window-bars'),
      pos: [g.player.pos.x, g.player.pos.z],
      bounds: [room.x0, room.x1, room.z0, room.z1],
      remaining: g.custody.currentState.active.releaseAt - Date.now(),
    };
  });
  assert.equal(cell.type, 'police-station');
  assert.ok(cell.hasHall && cell.hasCounter && cell.hasGate && cell.hasWindowBars, 'služebna musí mít chodbu, přepážku, celu i zamřížované okno');
  assert.ok(cell.pos[0] > 2.8 && cell.pos[0] < 5.8 && cell.pos[1] > -4.8 && cell.pos[1] < -1.4,
    `hráč má čekat v cele, ne v hale: ${cell.pos}`);
  assert.ok(cell.remaining > 0 && cell.remaining <= 30 * 60_000, 'doba zajištění se počítá podle skutečných hodin');
  assert.deepEqual(cell.bounds, [2.82, 5.78, -4.78, -1.43], 'během zajištění zůstává hráč uvnitř cely');
  if (await page.evaluate(() => window.game.pauseMenu.open))
    await page.evaluate(() => window.game.setPaused(false));
  assert.equal(await page.evaluate(() => window.game.paused), false, 'snímek interiéru se pořizuje bez překryvného menu');
  await page.evaluate(() => {
    const g = window.game;
    g.rig.firstPerson = true;
    g.player.spawn(3, -1.7, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.yaw = Math.atan2(4.18 - g.player.pos.x, -4.81 - g.player.pos.z);
    g.rig.pitch = 0.02;
    g.rig.snap();
    document.querySelectorAll('#hud-notify .notify').forEach(node => node.remove());
  });
  await page.waitForTimeout(400);

  const counts = await page.evaluate(() => {
    const g = window.game, info = g.renderer.info;
    info.reset();
    g.renderer.render(g.interiors.scene, g.camera);
    return { calls: info.render.calls, triangles: info.render.triangles };
  });
  assert.ok(counts.calls <= 12, `služebna má ${counts.calls} kreslicích volání (strop 12)`);
  assert.ok(counts.triangles <= 20_000, `služebna má ${counts.triangles} trojúhelníků (strop 20 000)`);
  console.log(`Interiér služebny: draw ${counts.calls}, tris ${counts.triangles}.`);
  await page.screenshot({ path: join(out, 'cela-po-zajisteni.png') });

  const custodySave = await page.evaluate(() => {
    const raw = localStorage.getItem('prague-life-custody-v1');
    const state = raw && JSON.parse(raw);
    if (!state?.active) throw new Error('Oddělený záznam zajištění se neuložil.');
    return state;
  });
  // Replacing only the position save with an older snapshot must not clear the independent case ledger.
  await page.evaluate(old => localStorage.setItem('prague-life-save', old), beforeSave);
  await page.reload();
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300_000 });
  await clearWeather(page);
  await page.waitForFunction(() => window.game.started && window.game.interiors.current?.type === 'police-station' &&
    window.game.custody.currentState.active?.id, null, { timeout: 90_000 });
  assert.equal(await page.evaluate(() => window.game.custody.currentState.active.id), custodySave.active.id,
    'starší pozice nesmí zrušit ani nahradit aktivní případ');
  assert.ok(await page.evaluate(() => window.game.player.pos.x > 2.8 && window.game.player.pos.z < -1.4),
    'po načtení staré pozice se hráč vrací do cely');

  await page.evaluate(() => {
    const g = window.game;
    const active = g.custody.currentState.active;
    active.releaseAt = Date.now() - 1;
    g.custody.update(0);
  });
  await page.waitForFunction(() => window.game.custody.currentState.active?.stage === 'decision' && window.game.hud.dialogOpen,
    null, { timeout: 15_000 });
  await page.getByRole('button', { name: /Obecně prospěšné práce/ }).click();
  assert.equal(await page.evaluate(() => window.game.custody.currentState.communityServiceDue), true,
    'soudní větev může nahradit pokutu úklidovou službou');
  await page.evaluate(async () => { await window.game.interiors.exit(); });
  await page.waitForFunction(() => window.game.jobs.shift?.communityService === true, null, { timeout: 15_000 });
  assert.equal(await page.evaluate(() => window.game.jobs.shift.job), 'upkeep', 'povinnost používá existující úklidovou brigádu na Kampě');
  assert.equal(await page.evaluate(() => window.game.custody.currentState.recordUntil > Date.now()), true,
    'záznam pro opakování přestupku trvá jen do zákonného dvanáctiměsíčního okna');

  const english = await page.evaluate(async () => {
    const { setLanguage, t } = await import('/src/i18n/index.ts');
    setLanguage('en');
    return [t('law.stationName'), t('law.court.title'), t('law.communityServiceStart')];
  });
  assert.deepEqual(english, ['Police station', 'Summary proceedings', 'Your community service, ordered at the hearing, is starting.']);
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('cs'));

  assert.deepEqual(errors, [], `chyby v konzoli: ${errors.join(' | ')}`);
  console.log('Zajištění, skutečná služebna OSM, cela, projednání, úklid a trvalý záznam: v pořádku.');
} finally {
  await browser.close();
}
