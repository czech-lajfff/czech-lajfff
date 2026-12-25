// Ověří oba koncertní sály v reálném režimu: nabídku, nákup, začátek, přestávku, druhou část a automatický konec.
// Hudební fráze je vytvořená WebAudio; v testu nevoláme žádné externí zdroje.
// Použití: GAME_URL=http://localhost:5176/ node tests/dev/concerts.mjs [výstupní složka]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, describe } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/concerts';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const check = (name, value, detail = '') => {
  console.log(`${value ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!value) errors.push(`assertion: ${name}${detail ? ` — ${detail}` : ''}`);
};
const waitFor = (fn, arg = null, timeout = 45_000) => page.waitForFunction(fn, arg, { timeout, polling: 100 });
const press = async key => { await page.keyboard.press(key); await page.waitForTimeout(250); };

try {
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('title', '1');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await page.evaluate(() => localStorage.removeItem('prague-life-save'));
  await startGame(page, { force: true });
  await waitFor(() => !!window.game?.places);
  await page.evaluate(() => {
    const g = window.game; g.economy.money = 100_000; window.__notes = [];
    const notify = g.hud.notify.bind(g.hud);
    g.hud.notify = (text, kind, ms) => { window.__notes.push(text); notify(text, kind, ms); };
  });

  const placeAt = async (id, lat, lon, date, hour) => {
    const point = await page.evaluate(async ({ lat, lon, date, hour }) => {
      const { toLocal } = await import('/src/geo/proj.ts');
      const [x, z] = toLocal(lat, lon), g = window.game;
      g.time.setDate(...date); g.time.seconds = hour * 3600;
      g.player.mode = 'foot'; g.player.spawn(x, z, 0);
      g.rig.firstPerson = false; g.rig.yaw = Math.PI; g.rig.pitch = .12; g.rig.target.copy(g.player.pos); g.rig.snap();
      return { x, z };
    }, { lat, lon, date, hour });
    await waitFor(({ x, z }) => window.game.world.isAreaLoaded(x, z, 80), point, 90_000);
    await waitFor(id => window.game.places.doors.some(d => d.landmark?.id === id), id, 45_000);
    const door = await page.evaluate(id => {
      const d = window.game.places.doors.find(d => d.landmark?.id === id);
      if (!d) throw new Error(`Missing landmark door: ${id}`);
      const g = window.game;
      g.player.spawn(d.x, d.z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
      return { x: d.x, z: d.z, type: d.type };
    }, id);
    await page.waitForTimeout(1000);
    return door;
  };

  // Rudolfinum · Dvořákova síň: anonymní modelový termín ve středu 23. 12. v 19.30.
  await placeAt('rudolfinum', 50.08998, 14.41538, [2026, 12, 23], 19.25);
  await press('KeyE');
  await waitFor(() => window.game.interiors.current?.name === 'Rudolfinum', null, 20_000);
  await waitFor(() => !window.game.fading, null, 10_000);
  await waitFor(() => window.game.interiors.spots?.some(s => typeof s.label === 'function' && s.label() === 'Pokladna'), null, 15_000);
  await press('KeyE');
  await waitFor(() => window.game.hud.dialogOpen);
  const rudolfinumText = await page.locator('#dialog').innerText();
  check('nabídka Rudolfinum jasně označí jako modelový program a doloží cenové rozpětí', rudolfinumText.includes('Dvořákova síň') && rudolfinumText.includes('19:30') && rudolfinumText.includes('90\u00a0min') && rudolfinumText.includes('MODELOVÝ PROGRAM') && /550\s*Kč/.test(rudolfinumText) && /1\s*800\s*Kč/.test(rudolfinumText), rudolfinumText.replace(/\s+/g, ' ').slice(0, 240));
  await page.screenshot({ path: `${out}/rudolfinum-pred.png` });
  await page.keyboard.press('Digit1');
  await waitFor(() => window.game.interiors.performance.active, null, 20_000);
  check('nákup a usazení v Rudolfinu', await page.evaluate(() => window.game.interiors.performance.active));
  await page.evaluate(() => window.game.time.advance(901));
  await waitFor(() => window.game.interiors.scene?.getObjectByName('concert:ensemble')?.visible === true, null, 10_000);
  await waitFor(() => !window.game.fading && !document.querySelector('#fade')?.classList.contains('on'), null, 10_000);
  const stageFloor = await page.evaluate(() => {
    const group = window.game.interiors.scene?.getObjectByName('concert:ensemble');
    const mesh = group?.children.find(child => child.isMesh);
    if (!mesh?.geometry) return null;
    mesh.geometry.computeBoundingBox();
    return mesh.geometry.boundingBox?.min.y ?? null;
  });
  check('postavy na pódiu Rudolfinum mají oporu na podlaze', stageFloor !== null && Math.abs(stageFloor - 1.2) < 0.01, `nejnižší bod ${stageFloor}`);
  await page.waitForTimeout(1000);
  await page.evaluate(() => document.querySelectorAll('.notify').forEach(n => n.remove()));
  await page.screenshot({ path: `${out}/rudolfinum-koncert-po.png` });
  check('syntetická hudba a orchestr se objeví při začátku', await page.evaluate(() => window.game.interiors.scene?.getObjectByName('concert:ensemble')?.visible === true));
  await page.evaluate(() => window.game.time.advance(40 * 60));
  await waitFor(() => window.game.interiors.performance.active && window.__notes?.some(n => n.includes('Přestávka')), null, 10_000);
  await page.evaluate(() => window.game.time.advance(15 * 60));
  await waitFor(() => window.__notes?.some(n => n.includes('Druhá část koncertu')), null, 10_000);
  await page.evaluate(() => window.game.time.advance(35 * 60));
  await waitFor(() => !window.game.interiors.performance.active && !window.game.interiors.scene, null, 20_000);
  check('po 90 minutách hráč automaticky odejde ven', await page.evaluate(() => !window.game.interiors.performance.active && !window.game.interiors.scene));

  // Obecní dům · Smetanova síň: modelový štědrodenní termín v 15.00, bez názvu pořadu či souboru.
  await page.evaluate(() => { const g = window.game; g.settings.language = 'en'; g.applySettings(); });
  await placeAt('obecni', 50.08765, 14.42815, [2026, 12, 24], 14.75);
  await press('KeyE');
  await waitFor(() => window.game.hud.dialogOpen);
  const smetanaText = await page.locator('#dialog').innerText();
  check('modelový program ve Smetanově síni se anglicky označí a ukáže cenové rozpětí', smetanaText.includes('Smetana Hall') && smetanaText.includes('15:00') && smetanaText.includes('90 min') && smetanaText.includes('MODEL PROGRAMME') && /CZK\s*500/.test(smetanaText) && /CZK\s*1,200/.test(smetanaText), smetanaText.replace(/\s+/g, ' '));
  await page.keyboard.press('Digit1');
  await waitFor(() => window.game.interiors.current?.type === 'municipal-house' && window.game.interiors.performance.active, null, 20_000);
  await waitFor(() => !window.game.fading && !document.querySelector('#fade')?.classList.contains('on'), null, 10_000);
  await page.waitForTimeout(1000);
  await page.evaluate(() => { document.querySelectorAll('.notify').forEach(n => n.remove()); if (window.__notes) window.__notes.length = 0; });
  await page.screenshot({ path: `${out}/smetanova-sin-pred.png` });
  await page.evaluate(() => window.game.time.advance(901));
  await waitFor(() => window.game.interiors.scene?.getObjectByName('concert:ensemble')?.visible === true, null, 10_000);
  await waitFor(() => !window.game.fading && !document.querySelector('#fade')?.classList.contains('on'), null, 10_000);
  await page.waitForTimeout(1000);
  await page.evaluate(() => document.querySelectorAll('.notify').forEach(n => n.remove()));
  await page.screenshot({ path: `${out}/smetanova-sin-koncert-po.png` });
  await page.evaluate(() => window.game.time.advance(90 * 60));
  await waitFor(() => !window.game.interiors.performance.active && !window.game.interiors.scene, null, 20_000);
  check('koncert v Smetanově síni končí a vrací hráče před Obecní dům', await page.evaluate(() => !window.game.interiors.performance.active && !window.game.interiors.scene));
} catch (e) {
  errors.push(e.stack ?? String(e));
} finally {
  console.log(`Prohlížeč: ${describe(browser)}`);
  await browser.close();
}
if (errors.length) {
  for (const e of errors) console.error(e);
  process.exitCode = 1;
} else console.log('Bez chyb v konzoli.');
