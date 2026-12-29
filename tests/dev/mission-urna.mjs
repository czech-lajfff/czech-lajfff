// Celý fiktivní průchod v herním režimu: brífink, dveře, dvě místnosti, návrat a předání.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = resolve(process.env.URNA_SHOT_DIR ?? 'test-results/mission-urna');
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('mode', 'sports');
url.searchParams.set('lang', 'cs');

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await fixClock(page, [2026, 12, 18, 11]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started && window.game.urnaExercise, null, { timeout: 300_000 });
  await clearWeather(page);
  assert.equal(await page.evaluate(() => window.game.gameMode), 'sports');
  assert.equal(await page.evaluate(() => window.game.phone.extraApps.some(a => a.id === 'urna-briefing')), true);

  const original = await page.evaluate(() => {
    const g = window.game;
    return { money: g.economy.money, pos: [g.player.pos.x, g.player.pos.z] };
  });
  await page.evaluate(() => {
    window.__urnaOrigin = { x: window.game.player.pos.x, z: window.game.player.pos.z };
    window.game.phone.toggle(true);
  });
  await page.locator('#phone [data-a="urna-briefing"]').click();
  await page.waitForSelector('#phone .urna-briefing');
  assert.match(await page.locator('#phone').innerText(), /Fiktivní příprava/);

  // Překlad i zákaz přijetí z vozidla se ověřují přes skutečný telefon a aplikaci.
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  assert.match(await page.locator('#phone').innerText(), /Fictional preparation/);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));

  const areas = ['roomA', 'corridor', 'roomB', 'entry', 'exit', 'handover'];
  const confirm = page.locator('#phone [data-a="urna:confirm"]');
  assert.equal(await confirm.isDisabled(), true);
  for (const id of areas) {
    await page.locator(`#phone .urna-space[data-v="${id}"]`).click();
    assert.equal(await page.locator(`#phone .urna-space[data-v="${id}"]`).getAttribute('aria-pressed'), 'true');
  }
  await page.evaluate(() => { window.game.player.mode = 'vehicle'; window.game.phone.refresh(); });
  assert.equal(await page.locator('#phone [data-a="urna:confirm"]').isDisabled(), true);
  await page.evaluate(() => { window.game.player.mode = 'foot'; window.game.phone.refresh(); });
  assert.equal(await page.locator('#phone [data-a="urna:confirm"]').isDisabled(), false);
  assert.match(await page.locator('#urna-progress').innerText(), /6\/6/);
  await confirm.click();
  await page.waitForFunction(() => window.game.interiors.current?.type === 'urna-training' && !window.game.fading, null, { timeout: 30_000 });
  assert.equal(await page.evaluate(() => window.game.urnaExercise.state.phase), 'inside');

  const setPosition = async (x, z, heading = 0) => page.evaluate(({ x, z, heading }) => {
    const g = window.game;
    g.player.spawn(x, z, heading);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, { x, z, heading });
  const pressE = async (touch = false) => page.evaluate(async touch => {
    const g = window.game;
    if (touch) {
      g.input.touchMode = true;
      g.input.press('KeyE');
    } else {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', bubbles: true }));
    }
    await g.waitSim(0.12);
    if (touch) g.input.touchMode = false;
  }, touch);

  // Neotevřené dveře skutečně blokují průchod; běžná interakce je otevře.
  await setPosition(-1.4, 0);
  assert.equal(await page.evaluate(() => window.game.player.collision.resolve(-1.5, 0, 0.35, 0).hit), true);
  await pressE(true);
  assert.equal(await page.evaluate(() => window.game.player.collision.resolve(-1.5, 0, 0.35, 0).hit), false);
  await setPosition(-3.25, -2.15);
  await pressE();
  assert.deepEqual(await page.evaluate(() => [...window.game.urnaExercise.state.checked]), ['roomA']);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  assert.match(await page.locator('#hud-mission').innerText(), /Check the marked rooms/);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));

  // Snímek po otevření prvních dveří ukazuje obecný model a civilně oblečeného dobrovolníka.
  await page.evaluate(() => {
    const g = window.game;
    window.__urnaRigUpdate = g.rig.update;
    g.player.avatar.root.visible = false;
    g.rig.update = () => {
      g.camera.position.set(-2.6, 2.35, 0.5);
      g.camera.lookAt(-4.55, 1.05, -2.4);
    };
  });
  await page.waitForTimeout(350);
  const sceneCounts = await page.evaluate(() => {
    const g = window.game, r = g.renderer, sm = g.renderer.shadowMap, info = g.renderer.info;
    const savedShadowRender = sm.render, renderShadow = sm.render.bind(sm);
    let shadowCalls = 0, shadowTriangles = 0;
    sm.render = function (...args) {
      const calls = info.render.calls, triangles = info.render.triangles;
      const result = renderShadow(...args);
      shadowCalls = info.render.calls - calls;
      shadowTriangles = info.render.triangles - triangles;
      return result;
    };
    r.render(g.interiors.scene, g.camera);
    sm.render = savedShadowRender;
    return { calls: info.render.calls, triangles: info.render.triangles, shadowCalls, shadowTriangles,
      volunteer: !!g.interiors.scene.getObjectByName('urna-volunteer') };
  });
  assert.equal(sceneCounts.volunteer, true);
  assert.ok(sceneCounts.calls <= 16, `interiér má ${sceneCounts.calls} draw callů (strop 16)`);
  assert.ok(sceneCounts.triangles <= 20_000, `interiér má ${sceneCounts.triangles} trojúhelníků (strop 20 000)`);
  assert.ok(sceneCounts.shadowCalls <= 4, `interiér má ${sceneCounts.shadowCalls} stínových draw callů (strop 4)`);
  assert.ok(sceneCounts.shadowTriangles <= 8_000,
    `interiér má ${sceneCounts.shadowTriangles} stínových trojúhelníků (strop 8 000)`);
  await page.screenshot({ path: join(out, 'urna-po.png') });
  await page.evaluate(() => {
    const g = window.game;
    g.rig.update = window.__urnaRigUpdate;
    g.player.avatar.root.visible = true;
  });

  // Druhá místnost je dostupná až po otevření jejích dveří.
  await setPosition(1.4, 0);
  await pressE();
  await setPosition(4.35, -2.15);
  await pressE();
  assert.equal(await page.evaluate(() => window.game.urnaExercise.state.checked.length), 2);
  await waitForSim(page, 9, Math.max(30_000, (9) * 6000));
  assert.equal(await page.evaluate(() => window.game.urnaExercise.volunteerAtHandover), true);
  assert.equal(await page.evaluate(() => window.game.urnaExercise.state.phase), 'inside');

  // Uložení uvnitř mise zachová jen venkovní návratovou pozici, nikoli model ani rozpracovaný stav.
  const save = await page.evaluate(() => {
    const g = window.game;
    if (!g.save()) throw new Error('Uložení bezpečné pozice selhalo');
    return JSON.parse(localStorage.getItem('prague-life-save'));
  });
  assert.ok(Math.hypot(save.pos[0] - original.pos[0], save.pos[1] - original.pos[1]) < 1,
    `uložení z interiéru musí zachovat venkovní bod: ${save.pos}`);
  assert.equal(save.jobs.interrupted, null);

  // Odchod je běžný návrat ven; figurant zůstane viditelný a předání je dostupné jen poblíž.
  await setPosition(0, 3.62);
  await pressE();
  await page.waitForFunction(() => window.game.urnaExercise.state.phase === 'handover' &&
    !window.game.interiors.scene && window.game.outdoors, null, { timeout: 30_000 });
  assert.equal(await page.evaluate(() => !!window.game.scene.getObjectByName('urna-volunteer')), true);
  assert.match(await page.locator('#hud-mission').innerText(), /předání/i);
  const outdoorDelta = await page.evaluate(() => {
    const g = window.game, r = g.renderer, figure = g.scene.getObjectByName('urna-volunteer');
    if (!figure?.parent) throw new Error('Chybí figurant ve venkovní scéně');
    const sm = r.shadowMap, savedShadowRender = sm.render, renderShadow = sm.render.bind(sm), info = r.info;
    const sample = () => {
      let shadowCalls = 0, shadowTriangles = 0;
      sm.render = function (...args) {
        const calls = info.render.calls, triangles = info.render.triangles;
        const result = renderShadow(...args);
        shadowCalls = info.render.calls - calls;
        shadowTriangles = info.render.triangles - triangles;
        return result;
      };
      r.render(g.scene, g.camera);
      sm.render = savedShadowRender;
      return { calls: info.render.calls, triangles: info.render.triangles, shadowCalls, shadowTriangles };
    };
    const withVolunteer = sample();
    const parent = figure.parent;
    parent.remove(figure);
    const withoutVolunteer = sample();
    parent.add(figure);
    return { calls: withVolunteer.calls - withoutVolunteer.calls,
      triangles: withVolunteer.triangles - withoutVolunteer.triangles,
      shadowCalls: withVolunteer.shadowCalls - withoutVolunteer.shadowCalls,
      shadowTriangles: withVolunteer.shadowTriangles - withoutVolunteer.shadowTriangles };
  });
  assert.ok(outdoorDelta.calls <= 2, `venkovní cvičení přidává ${outdoorDelta.calls} draw callů (strop +2)`);
  assert.ok(outdoorDelta.triangles <= 8_000, `venkovní cvičení přidává ${outdoorDelta.triangles} trojúhelníků (strop +8 000)`);
  assert.ok(outdoorDelta.shadowCalls <= 1, `venkovní cvičení přidává ${outdoorDelta.shadowCalls} stínových draw callů (strop +1)`);
  assert.ok(outdoorDelta.shadowTriangles <= 4_000,
    `venkovní cvičení přidává ${outdoorDelta.shadowTriangles} stínových trojúhelníků (strop +4 000)`);
  await page.screenshot({ path: join(out, 'urna-navrat.png') });
  await pressE();
  await page.waitForSelector('#dialog:not(.hidden)');
  assert.match(await page.locator('#dialog').innerText(), /Vyhodnocení cvičení/);
  assert.match(await page.locator('#dialog').innerText(), /vlastní srovnání/);
  assert.equal(await page.evaluate(() => window.game.economy.money), original.money);
  assert.equal(await page.evaluate(() => !!window.game.scene.getObjectByName('urna-volunteer')), false);
  await page.screenshot({ path: join(out, 'urna-vyhodnoceni.png') });
  await page.locator('#dialog button').last().click();

  // Ukončení druhého běhu před průchodem nemá pokutu ani výsledek; po úklidu lze začít znovu.
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('#phone [data-a="urna-briefing"]').click();
  for (const id of areas) await page.locator(`#phone .urna-space[data-v="${id}"]`).click();
  await page.locator('#phone [data-a="urna:confirm"]').click();
  await page.waitForFunction(() => window.game.interiors.current?.type === 'urna-training' && !window.game.fading, null, { timeout: 30_000 });
  await setPosition(0, 3.62);
  await pressE();
  await page.waitForFunction(() => window.game.urnaExercise.state.phase === 'idle' &&
    !window.game.interiors.scene && window.game.outdoors, null, { timeout: 30_000 });
  assert.equal(await page.evaluate(() => window.game.urnaExercise.lastResultSeconds), null);
  assert.equal(await page.evaluate(() => window.game.economy.money), original.money);
  await page.waitForTimeout(500);
  assert.deepEqual(errors, []);
  console.log(`Cvičení prošlo; interiér ${sceneCounts.calls} draw / ${sceneCounts.triangles} tr. (+${sceneCounts.shadowCalls} stín / ${sceneCounts.shadowTriangles} tr.), venkovní rozdíl +${outdoorDelta.calls} draw / +${outdoorDelta.triangles} tr. (+${outdoorDelta.shadowCalls} stín / +${outdoorDelta.shadowTriangles} tr.), návrat a předání bez odměny, bezpečné uložení a zrušení bez chyb.`);
} finally {
  await browser.close();
}
