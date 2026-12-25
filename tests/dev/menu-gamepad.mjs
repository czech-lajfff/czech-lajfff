// Gamepad v úvodní nabídce (#248): samostatný malý běh 640 × 360, nízká kvalita, aby vzorkování ovladače
// nezáviselo na plynulosti titulní smyčky. Tlačítko držíme, dokud hra aspoň dvakrát nepřečte gamepad a neprojeví
// se očekávaná reakce; uvolnění potvrdíme stejně dvěma čteními. Žádné pevné čekání ani počet snímků.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/menu-gamepad.mjs
import assert from 'node:assert/strict';
import { launchBrowser, gameUrl, checkRenderer, describe } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
const errors = [];
const listen = (page) => {
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
};

try {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const page = await context.newPage();
  listen(page);
  await fixClock(page);
  const url = gameUrl({ title: true });
  url.searchParams.set('lang', 'cs');
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await clearWeather(page);
  await page.waitForSelector('#loading.title-ready #title-modes');

  // Před A na Multiplayeru musí být zobrazené vysvětlení jiné karty, aby test neprošel starým textem „přáteli“.
  await page.locator('#title-planned-button').click({ force: true });
  await page.locator('#title-modes [data-mode="mmo"]').click({ force: true });
  const statusBeforePad = (await page.locator('#title-modes [role=status]').innerText()).trim();
  assert.ok(statusBeforePad && !statusBeforePad.includes('přáteli'), 'před gamepadem je vysvětlení jiné karty');

  await page.bringToFront();
  await page.evaluate((before) => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = window.__menuTestPad = { index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons, connected: true };
    window.__menuPadReads = [];
    window.__statusBeforePad = before;
    // Okno pod Xvfb nemusí mít fokus OS; hra sama čte document.hasFocus() a bez fokusu gamepad ignoruje.
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true });
    // Zaznamenej každé čtení ovladače hrou (maska stisknutých tlačítek v okamžiku čtení).
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => {
        let mask = 0;
        for (let i = 0; i < pad.buttons.length; i++) if (pad.buttons[i].pressed) mask |= 1 << i;
        window.__menuPadReads.push(mask);
        return [pad];
      },
    });
    // Vzorkování hry nesmí viset na titulní smyčce ani na rAF compositoru: po zastavení renderu ho pohání časovač.
    window.game.renderer.setAnimationLoop(null);
    window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 10);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
  }, statusBeforePad);

  // Když hra gamepad nečte (např. po vyřazení installGamepad), poll se nikdy nespustí a test to pozná hned.
  await page.waitForFunction(() => window.__menuPadReads.length >= 2, null, { timeout: 15_000, polling: 20 })
    .catch(error => { throw new Error('gamepad: hra nečte navigator.getGamepads()', { cause: error }); });

  const padButton = async (index, label, reaction) => {
    const start = await page.evaluate((index) => {
      const button = window.__menuTestPad.buttons[index];
      button.pressed = true; button.value = 1;
      return window.__menuPadReads.length;
    }, index);
    // Držet, dokud hra aspoň dvakrát nepřečte stisknuté tlačítko.
    await page.waitForFunction(({ start, index }) => {
      const bit = 1 << index;
      return window.__menuPadReads.slice(start).filter(mask => (mask & bit) !== 0).length >= 2;
    }, { start, index }, { timeout: 30_000, polling: 20 })
      .catch(error => { throw new Error(`gamepad ${label}: hra dvakrát nepřečetla stisknuté tlačítko`, { cause: error }); });
    await page.waitForFunction(reaction, null, { timeout: 30_000, polling: 20 })
      .catch(error => { throw new Error(`gamepad ${label}: očekávaná reakce nepřišla`, { cause: error }); });
    const released = await page.evaluate((index) => {
      const button = window.__menuTestPad.buttons[index];
      button.pressed = false; button.value = 0;
      return window.__menuPadReads.length;
    }, index);
    // Uvolnění potvrď stejně: aspoň dvě čtení hrou už vidí tlačítko uvolněné.
    await page.waitForFunction(({ start, index }) => {
      const bit = 1 << index;
      return window.__menuPadReads.slice(start).filter(mask => (mask & bit) === 0).length >= 2;
    }, { start: released, index }, { timeout: 30_000, polling: 20 })
      .catch(error => { throw new Error(`gamepad ${label}: hra dvakrát nepřečetla uvolněné tlačítko`, { cause: error }); });
  };

  await page.locator('#title-modes [data-mode="sports"]').focus();
  await padButton(13, 'D-pad dolů na Připravované režimy', () => document.activeElement?.id === 'title-planned-button');
  await padButton(13, 'D-pad dolů', () => document.activeElement?.dataset?.mode === 'multiplayer');
  await padButton(15, 'D-pad vpravo', () => document.activeElement?.dataset?.mode === 'mmo');
  await padButton(14, 'D-pad vlevo', () => document.activeElement?.dataset?.mode === 'multiplayer');
  await padButton(0, 'A na Multiplayeru', () => {
    const status = document.querySelector('#title-modes [role=status]');
    return !status?.hidden && status.textContent?.includes('přáteli') && status.textContent !== window.__statusBeforePad;
  });
  assert.equal(await page.evaluate(() => !!window.game.started), false, 'gamepad: oznámený režim hru nespustí');
  await padButton(1, 'B zavření seznamu', () => document.querySelector('#title-modes').hidden
    && document.activeElement?.id === 'title-modes-button');
  await padButton(0, 'A na tlačítku Režimy', () => !document.querySelector('#title-modes').hidden
    && document.activeElement?.dataset?.mode === 'real-life');
  await context.close();
  assert.deepEqual(errors, []);
  console.log('✓ gamepad: šipky přesouvají fokus po kartách, A otevře vysvětlení, B zavře seznam a A na Režimech ho otevře');
  console.log('MENU_GAMEPAD_OK 1 kontrol');
} finally {
  await browser.close();
}
