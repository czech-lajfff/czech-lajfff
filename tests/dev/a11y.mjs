import { captureScreenshot } from '../lib/screenshot.mjs';
// Ovládání od titulní obrazovky až po uložení bez kliknutí. A11Y_SHOT uloží stejný pohled i na main.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, checkQuality, T } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1000, height: 720 } });
  page.setDefaultTimeout(30_000 * T);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173');
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await page.locator('#start-btn').waitFor({ timeout: 300000 });
  await checkRenderer(page);
  await checkQuality(page, 'low');
  if (process.env.BINDINGS_SHOT) {
    await page.locator('#settings-btn').click();
    const section = page.locator('.settings-panel section').filter({has:page.locator('#set-invert')});
    await captureScreenshot(page, {path:process.env.BINDINGS_SHOT}, section);
  } else if (process.env.A11Y_SHOT) {
    await captureScreenshot(page, { path: process.env.A11Y_SHOT });
  } else {
    const key = k => page.keyboard.press(k);
    const focused = sel => page.evaluate(s => document.activeElement?.matches(s), sel);
    async function tabTo(sel) {
      for (let i = 0; i < 80; i++) { if (await focused(sel)) return; await key('Tab'); }
      assert.fail('Nedosažitelný fokus: ' + sel);
    }
    // Kontrast dle relativní luminance sRGB, na titulní obrazovce proti nejsvětlejší části gradientu.
    async function contrast(sel, bg) {
      const colors = await page.locator(sel).first().evaluate((el, bg) => [
        getComputedStyle(el).color, bg || getComputedStyle(el).backgroundColor,
      ], bg);
      const lum = rgb => rgb.match(/\d+/g).slice(0, 3).map(Number).map(c => c / 255)
        .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        .reduce((a,c,i) => a + c * [0.2126,0.7152,0.0722][i], 0);
      const [a,b] = colors.map(lum).sort((a,b) => b-a);
      const ratio = (a + 0.05) / (b + 0.05);
      console.log(sel, ratio.toFixed(2) + ':1'); assert.ok(ratio >= 4.5);
    }
    async function namedControls(sel) {
      const bad = await page.locator(sel).locator('button, input, select').evaluateAll(els => els.filter(el =>
        el.getClientRects().length && !(el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent)?.trim()
      ).map(el => el.outerHTML));
      assert.deepEqual(bad, []);
    }
    await namedControls('#loading');
    await contrast('.credits', 'rgb(43,58,82)');
    await tabTo('#settings-btn'); await key('Enter');
    const settings = page.getByRole('dialog', { name: 'Nastavení' });
    await settings.waitFor();
    // kvalitu vybírají jen náhledy: fokus je na zvolené úrovni, Tab dojde přes konec zpět na první
    assert.ok(await focused('[data-quality][aria-pressed="true"]'));
    assert.ok(await settings.getByRole('group', { name: 'Kvalita' }).getByRole('button', { name: /Vysoká/ }).isVisible());
    await tabTo('[data-act="close"]');
    await key('Tab'); assert.ok(await focused('[data-quality="low"]'));
    await key('Shift+Tab'); assert.ok(await focused('[data-act="close"]'));
    await tabTo('#set-graphics-more');
    assert.equal(await page.locator('#set-shadows').isVisible(), false);
    await key('Enter');
    assert.equal(await page.locator('#set-graphics-more').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#set-ultra-effects').isVisible(), true);
    await contrast('.settings-panel .menu-hint', 'rgb(18,24,33)');
    await namedControls('#settings');
    const fov = page.locator('input[data-k="fov"]');
    await tabTo('input[data-k="fov"]'); const before = Number(await fov.inputValue());
    await key('ArrowRight'); assert.equal(Number(await fov.inputValue()), before + 1);
    const font = () => settings.locator('.menu-hint').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const small = await font();
    await tabTo('[data-toggle="largeText"]'); await key('Space');
    assert.ok(await font() >= small * 1.25);
    assert.ok(await settings.getByRole('checkbox', { name: 'Větší písmo' }).isChecked());
    await tabTo('[data-toggle="reducedMotion"]'); await key('Space');
    assert.ok(await page.evaluate(() => game.settings.reducedMotion));
    await tabTo('#set-key'); await page.locator('#set-key').selectOption('KeyI');
    assert.equal(await page.locator('#set-key').inputValue(), 'KeyI');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage['prague-life-settings']).bindings.KeyW), 'KeyI');
    await tabTo('[data-toggle="muted"]'); await key('Space');
    assert.ok(await page.evaluate(() => JSON.parse(localStorage['prague-life-settings']).muted));
    await key('Escape'); assert.ok(await focused('#settings-btn'));
    await tabTo('#start-btn'); await key('Enter');
    await page.locator('#hud').waitFor();
    await page.keyboard.down('i');
    assert.equal(await page.evaluate(() => game.input.value('KeyW')), 1);
    await page.keyboard.up('i');
    await page.keyboard.down('w');
    assert.equal(await page.evaluate(() => game.input.value('KeyW')), 0);
    await page.keyboard.up('w');
    const start = await page.evaluate(() => ({yaw:game.rig.yaw, x:game.player.pos.x, z:game.player.pos.z}));
    await page.evaluate(() => {
      game.alcohol = { at: Date.now(), level: 1, doses: [] };
      game.tickEnergy();
      const pad = window.testPad = { index:0, mapping:'standard', axes:[0.1,-1,0.7,0],
        buttons:Array.from({length:17}, () => ({pressed:false,value:0})) };
      Object.defineProperty(navigator,'getGamepads',{value:() => [pad]});
      window.dispatchEvent(Object.assign(new Event('gamepadconnected'),{gamepad:pad}));
    });
    await page.waitForFunction(() => game.input.value('KeyW') > 0.99);
    assert.equal(await page.evaluate(() => game.input.value('KeyD')), 0);
    await page.waitForFunction(p => Math.abs(game.rig.yaw - p.yaw) > 0.01, start);
    await page.waitForFunction(p => Math.hypot(game.player.pos.x - p.x, game.player.pos.z - p.z) > 0.02, start);
    assert.equal(await page.evaluate(() => game.camera.fov - game.settings.fov), 0);
    await page.evaluate(() => {
      if (game.player.drunk < .8 || document.querySelector('#app.alcohol-blur') || Math.abs(game.camera.matrix.elements[1]) > 1e-6)
        throw new Error('Omezení pohybu při aktivním účinku nápoje');
      game.alcohol = { at: Date.now(), level: 0, doses: [] };
      game.tickEnergy();
    });
    async function button(i) {
      await page.evaluate(async i => {
        const b = testPad.buttons[i];
        b.value = 1; b.pressed = true;
        await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
        b.value = 0; b.pressed = false;
        await new Promise(requestAnimationFrame);
      }, i);
    }
    await button(3); await page.getByRole('dialog', { name: 'Telefon' }).waitFor();
    await namedControls('#phone');
    const app = await page.evaluate(() => document.activeElement.dataset.a);
    await button(13);
    assert.notEqual(await page.evaluate(() => document.activeElement.dataset.a), app);
    await tabTo('[data-a="help"]'); await button(0);
    assert.match(await page.locator('#phone').innerText(), /IASD/);
    await button(1); await page.locator('#phone [data-a="help"]').waitFor();
    await button(1); await page.locator('#phone').waitFor({state:'hidden'});
    await key('p'); await page.locator('#phone').waitFor();
    await tabTo('[data-a="tickets"]'); await key('Enter');
    assert.ok(await page.getByRole('button', { name: 'Zpět' }).isVisible());
    // Esc vrací o krok: z aplikace na domovskou obrazovku (fokus na její dlaždici), odtud telefon zavře
    await key('Escape'); await page.locator('#phone [data-a="help"]').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.a), 'tickets');
    await key('Escape'); await page.locator('#phone').waitFor({state:'hidden'});
    await key('Escape'); await page.locator('#pause').waitFor();
    await namedControls('#pause');
    await key('ArrowDown'); assert.ok(await focused('#pause [data-act="save"]'));
    await key('ArrowDown'); assert.ok(await focused('#pause [data-act="settings"]'));
    await tabTo('#pause [data-act="save"]'); await key('Enter');
    assert.ok(await page.evaluate(() => !!localStorage['prague-life-save']));
    await contrast('#pause [data-act="save"]');
    assert.equal(await page.locator('#hud-notify').getAttribute('aria-live'), 'polite');
    await tabTo('#pause [data-act="resume"]'); await key('Enter');
    await page.locator('#pause').waitFor({state:'hidden'});
    // Jen příprava situace; vlastní výběr v dialogu opět přes klávesnici.
    await page.evaluate(() => window.game.hud.dialog('Test', '', [{label:'A', action() {}}]));
    await page.getByRole('dialog', {name:'Test'}).waitFor();
    assert.ok(await focused('#dialog button:first-child')); await key('ArrowDown'); await key('Enter');
    await page.locator('#dialog').waitFor({state:'hidden'});

    // Dlouhý obsah se nejdřív čte od začátku. Tab i ovladač pak doposunou na první akci.
    const viewport = page.viewportSize();
    await page.setViewportSize({width:320,height:480});
    const openLong = () => page.evaluate(() => game.hud.dialog('Test', '<p>Text</p>'.repeat(30), [{label:'A', action() {}}]));
    const dialogScroll = () => page.locator('#dialog').evaluate(el => Math.max(el.scrollTop, el.querySelector('.dialog-scroll').scrollTop));
    for (const move of [() => key('Tab'), () => button(13)]) {
      await openLong();
      assert.ok(await focused('#dialog-heading'));
      assert.equal(await dialogScroll(), 0);
      await move();
      assert.ok(await focused('#dialog .opts button:first-child'));
      assert.ok(await dialogScroll() > 0);
      await key('Escape');
      await page.locator('#dialog').waitFor({state:'hidden'});
    }
    await page.setViewportSize(viewport);

    // Připravit místo a vozidlo; tah, zatáčení a klapky ovládá podvržený ovladač.
    async function enter(kind) {
      await page.evaluate(kind => {
        const current = game.vehicles.current;
        if (current) {
          current.speed = 0;
          current.airborne = false;
          game.vehicles.tryExit();
          if (game.vehicles.current) throw new Error('Testu se nepodařilo bezpečně vystoupit z předchozího vozidla');
        }
        game.economy.money = 100000;
        const v = game.vehicles.vehicles.find(v => v.kind === kind);
        game.player.spawn(v.pos.x + 3, v.pos.z); game.vehicles.enter(v);
        testPad.axes = [0.6,0,0,0]; testPad.buttons[7].value = 0.8;
      }, kind);
    }
    await enter('car');
    await page.waitForFunction(() => game.input.value('KeyW') === 0.8 && game.vehicles.current.speed > 0);
    await enter('plane');
    await page.waitForFunction(() => game.vehicles.current.throttle > 0);
    const flaps = await page.evaluate(() => game.vehicles.current.flaps);
    await button(12);
    assert.notEqual(await page.evaluate(() => game.vehicles.current.flaps), flaps);
    await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'),{gamepad:testPad})));
    assert.equal(await page.evaluate(() => game.input.value('ShiftLeft')), 0);
    assert.deepEqual(errors, []);
  }
} finally { await browser.close(); }
