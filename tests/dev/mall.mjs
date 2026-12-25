// E u skutečného vchodu, oba způsoby přesunu mezi podlažími, pokladna, živý kalendář i bezpečný návrat.
// --baseline pořídí stejné záběry obecného typu „mall“ z main (na tomto místě ještě žádný vchod není).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const baseline = process.argv.includes('--baseline');
const out = process.env.MALL_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', reducedMotion: 'no-preference' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, a) => page.evaluate(fn, a);
const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 * T });
const [x, z] = toLocal(50.072114, 14.4026545);
const clock = (date, seconds) => ev(([date, seconds]) => {
  const g = window.game;
  g.time.setDate(...date); g.time.seconds = seconds; g.time.paused = true;
}, [date, seconds]);
const setPos = (x, z) => ev(([x, z]) => {
  const g = window.game, y = g.interiors.scene ? Infinity : g.terrain.heightAt(x, z) + 2;
  g.player.spawn(x, z, Math.PI, y); g.rig.target.copy(g.player.pos); g.rig.snap();
}, [x, z]);
const interactionKey = 'i';
const interact = async (label) => {
  try {
    await page.waitForFunction(s => document.querySelector('#hud-prompt.show')?.textContent.includes(s), label, { timeout: 12_000 * T });
  } catch (e) {
    const state = await ev(() => {
      const g = window.game;
      return { prompt: document.querySelector('#hud-prompt.show')?.textContent, room: g.interiors.current,
        pos: g.player.pos.toArray(), travel: g.canTravel, fading: g.fading, dialog: g.hud.dialogOpen, ui: g.input.uiOpen };
    });
    throw new Error(`Chybí nabídka „${label}“: ${JSON.stringify(state)}`, { cause: e });
  }
  console.log(`${interactionKey.toUpperCase()}: ${label}`);
  await page.keyboard.press(interactionKey);
  // Než posuneme kalendář, musí proběhnout snímek, který stisk interakce skutečně obslouží.
  await ev(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
};
const atFloor = (y) => wait(y => {
  const g = window.game;
  return g.interiors.scene && g.player.mode === 'foot' && Math.abs(g.player.pos.y - y) < .15 && !g.fading;
}, y);
const leave = () => wait(() => window.game.canTravel);
const dec = [2026, 12, 12];
const order = page.getByRole('button', { name: /140/ }).first();

async function picture(name, eye, aim) {
  const res = await ev(async ([eye, aim]) => {
    const g = window.game;
    g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...aim); };
    g.player.setVisible(false);
    await g.waitSim(.35);
    const { calls, triangles } = g.renderer.info.render;
    return { calls, triangles, people: g.interiors.crowd.count };
  }, [eye, aim]);
  console.log(`${name}: ${JSON.stringify(res)}`);
  if (!baseline) assert(res.calls <= 16 && res.triangles <= 32_000, 'interiér v rozpočtu');
  if (out) {
    await ev(() => { for (const e of document.querySelectorAll('#hud, #minimap, .hud')) e.style.visibility = 'hidden'; });
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    await ev(() => { for (const e of document.querySelectorAll('#hud, #minimap, .hud')) e.style.visibility = ''; });
  }
  await ev(() => { const g = window.game; delete g.rig.update; g.player.setVisible(true); });
}

try {
  await fixClock(page, dec);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 90_000 * T });
  await wait(() => window.game?.started);
  await clearWeather(page);
  await clock(dec, 12 * 3600);
  await setPos(x, z);
  await wait(([x, z]) => window.game.world.isAreaLoaded(x, z, 420), [x, z]);

  if (baseline) {
    await ev(([x, z]) => window.game.interiors.enter('mall', 'Obchodní centrum', x, z, 203), [x, z]);
    await atFloor(0);
  } else {
    await ev(() => {
      const g = window.game;
      g.setSettings({ ...g.settings, bindings: { ...g.settings.bindings, KeyE: 'KeyI' } });
    });
    await interact('Vstoupit: Obchodní centrum');
    await atFloor(0);
    assert.equal(await ev(() => window.game.interiors.current.type), 'shopping-centre');
    const before = await ev(() => window.game.interiors.crowd.count);
    await clock([2026, 12, 11], 12 * 3600);
    await wait(n => window.game.interiors.crowd.count < n, before);
    await clock([2026, 12, 11], 9 * 3600);
    await wait(() => window.game.interiors.crowd.count === 8);
    await clock([2026, 6, 13], 12 * 3600);
    await wait(() => window.game.interiors.scene.getObjectByName('mall-christmas')?.visible === false);
    await clock(dec, 12 * 3600);
    await wait(n => window.game.interiors.crowd.count === n &&
      window.game.interiors.scene.getObjectByName('mall-christmas')?.visible === true, before);
  }
  await picture('prizemi', [1.5, 1.8, 12.5], [0, 3.5, -6.5]);

  if (!baseline) {
    // Přechod do patra probíhá po eskalátoru, nikoli výměnou scény.
    await setPos(-1.12, 7.05);
    await interact('Eskalátor do 1.\u00a0patra');
    await wait(() => window.game.player.mode === 'cutscene' && window.game.player.pos.y > .5);
    await atFloor(4.65);
    // Horní patro nedovolí objednávku z pokladny pod ním.
    await setPos(11.35, 8.7);
    await wait(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Rychlé občerstvení'));
    assert(!(await page.locator('#hud-prompt').textContent()).includes('Kavárna'));
    await interact('Rychlé občerstvení');
    await order.waitFor({ timeout: 10_000 * T });
    const buy = await order.evaluate(button => {
      const g = window.game, money = g.economy.money, logs = g.economy.log.length;
      g.energy.level = 60; g.player.stamina = .1;
      button.click();
      const entries = g.economy.log.slice(0, g.economy.log.length - logs);
      // První občerstvení může dokončit i odměňovaný krok Výletu.
      return {
        paid: entries.some(e => e.amount === -140) && g.economy.money === money + entries.reduce((s, e) => s + e.amount, 0),
        energy: g.energy.level, stamina: g.player.stamina,
      };
    });
    assert.deepEqual(buy, { paid: true, energy: 60, stamina: .1 });
    await interact('Rychlé občerstvení');
    await ev(() => { window.game.economy.money = 0; });
    await order.click();
    assert.equal(await ev(() => window.game.economy.money), 0);
  }
  await picture('ochoz', [5.9, 6.35, -5.35], [0, 3.6, 9.5]);

  if (!baseline) {
    await setPos(-1.6, -12.1);
    await interact('Výtah do přízemí');
    await atFloor(0);
    await interact('Výtah do 1.\u00a0patra');
    await atFloor(4.65);

    // Po změně jazyka je přístupná i anglická nabídka. Zavírání zneplatní rozpracovaný nákup.
    await ev(async () => (await import('/src/i18n/index.ts')).setLanguage('en'));
    await setPos(11.35, 8.7);
    await interact('Order · Fast food');
    await order.waitFor({ timeout: 10_000 * T });
    await clock([2026, 12, 24], 11 * 3600 + 56 * 60);
    await page.locator('#hud-notify').getByText('The shopping centre is closing soon.', { exact: true }).waitFor({ timeout: 10_000 * T });
    // Uložení uvnitř nepřenese kapesní souřadnice na mapu města.
    assert(await ev(([x, z]) => {
      const g = window.game;
      if (!g.save()) return false;
      const pos = g.constructor.loadSave()?.pos;
      return pos && Math.hypot(pos[0] - x, pos[1] - z) < 3.6;
    }, [x, z]));
    // Uloženou pozici nastražíme odlišně, aby test poznal uložení po zavření.
    await ev(() => { window.game.safeSpot.x += 1; window.game.save(); });
    await clock([2026, 12, 24], 12 * 3600);
    await leave();
    assert.equal(await ev(() => window.game.hud.dialogOpen), false);
    const outside = await ev(([x, z]) => {
      const g = window.game, p = g.player.pos, c = g.collision.resolve(p.x, p.z, .35, p.y);
      const ground = g.collision.groundAt(p.x, p.z, p.y);
      return { distance: Math.hypot(p.x - x, p.z - z), hit: c.hit, water: ground.water,
        inside: g.collision.inside(p.x, p.z, p.y + .5), height: p.y - ground.y, people: g.interiors.crowd.count };
    }, [x, z]);
    assert(outside.distance < 3.6 && !outside.hit && !outside.water && !outside.inside && Math.abs(outside.height) < .15
      && outside.people === 0, 'výstup na bezpečném chodníku, postavy se uvolnily: ' + JSON.stringify(outside));


    await wait(() => {
      const g = window.game, saved = g.constructor.loadSave()?.pos, p = g.player.pos;
      return saved && Math.hypot(saved[0] - p.x, saved[1] - p.z) < .05;
    });
    await interact('Shopping centre closed · today 09:00–12:00');
    assert(await ev(() => !window.game.interiors.scene && !window.game.fading));
    await clock([2026, 12, 26], 12 * 3600);
    await interact('Shopping centre closed for the holiday');
    assert(await ev(() => !window.game.interiors.scene && !window.game.fading));
    await clock([2026, 4, 6], 12 * 3600);
    await interact('Shopping centre closed for the holiday');
    assert(await ev(() => !window.game.interiors.scene && !window.game.fading));

    await clock(dec, 12 * 3600);
    await interact('Enter: Shopping centre');
    await atFloor(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setPos(-1.12, 7.05);
    await interact('Take the escalator to the first floor');
    await atFloor(4.65);
    await setPos(1.12, -7.7);
    await interact('Take the escalator to the ground floor');
    await atFloor(0);
    await setPos(0, 12.1);
    await interact('Go outside');
    await leave();
  }
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
  console.log('✓ obchodní centrum: ověřeno bez chyb v konzoli');
} finally {
  await b.close();
}
