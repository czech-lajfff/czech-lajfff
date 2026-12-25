// HUD dronu po přepnutí jazyka v pauze: #drone-hud se musí okamžitě překreslit přes onLanguageChange,
// ne až dalším snímkem letu; texty jdou jen přes t() a fmtDist. Kontrola ověří češtinu před pauzou,
// přepnutí na angličtinu a zpět v nastavení za pauzy bez reloadu a shodu hodnot i formátu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/hud-jazyk.mjs
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine)
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, soft } from '../lib/browser.mjs';

const T = soft ? 4 : 1;
const browser = await launchBrowser();
let failed = false;
let checks = 0;
const check = (ok, msg) => { checks++; console.log(`${ok ? '✔' : '✘'} ${msg}`); if (!ok) failed = true; };
const errors = [];
try {
  const page = await browser.newPage({ viewport: soft ? { width: 800, height: 450 } : { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const hud = page.locator('#drone-hud .stats');
  const hudText = () => hud.textContent();
  const parse = (text) => {
    const m = /^(Výška|Altitude): (.+?) · (Vzdálenost|Distance): (.+?) · (Baterie|Battery): (.+?%) · (Signál|Signal): .+$/.exec(text ?? '');
    if (!m) return null;
    const num = (s) => Number(s.replace(/[\u00a0\s]/g, '').replace(',', '.').replace(/[^\d.-]/g, ''));
    return { labels: [m[1], m[3], m[5]], altitude: num(m[2]), distance: num(m[4]), battery: num(m[6]) };
  };

  const url = gameUrl();
  if (soft) url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await startGame(page);
  check(await ev(() => window.game.settings.language === 'cs' && document.documentElement.lang === 'cs'), 'výchozí jazyk hry je čeština');

  // HUD dronu otevřený z telefonu jako hráč; první snímek letu ho naplní česky.
  await page.keyboard.press('KeyP');
  const droneBtn = page.locator('#phone [data-a="drone"]');
  await droneBtn.waitFor({ state: 'visible', timeout: 30_000 * T });
  await droneBtn.click({ force: true });
  await page.locator('#dialog .opts button').first().click({ force: true });
  await page.waitForFunction(() => window.game.droneState !== null, null, { timeout: 30_000 * T });
  await hud.waitFor({ state: 'visible', timeout: 30_000 * T });
  await page.waitForFunction(() => /^Výška:/.test(document.querySelector('#drone-hud .stats')?.textContent ?? ''), null, { timeout: 60_000 * T });

  // Pauza: snímek letu se přestane aktualizovat, takže překreslení musí zajistit onLanguageChange.
  await ev(() => window.game.setPaused(true));
  await page.locator('#pause [data-act="settings"]').waitFor({ state: 'visible', timeout: 15_000 * T });
  await page.locator('#pause [data-act="settings"]').click({ force: true });
  await page.locator('#set-lang').waitFor({ state: 'visible', timeout: 15_000 * T });
  check(await ev(() => window.game.paused && window.game.droneState !== null), 'hra je v pauze s aktivním dronem');

  const czText = await hudText();
  const cz = parse(czText);
  check(!!cz && cz.labels.join('|') === 'Výška|Vzdálenost|Baterie', `čeština před přepnutím: „${czText}“`);
  check(!!cz && /^Výška: .+ · Vzdálenost: .+ · Baterie: .+\u00a0% · Signál/.test(czText), 'český text má jednotky přes fmtDist a procenta s pevnou mezerou');

  await page.selectOption('#set-lang', 'en');
  await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 15_000 * T });
  const enText = await hudText();
  const en = parse(enText);
  check(!!en && en.labels.join('|') === 'Altitude|Distance|Battery', `angličtina v pauze bez reloadu: „${enText}“`);
  check(!!en && !!cz && en.altitude === cz.altitude && en.distance === cz.distance && en.battery === cz.battery,
    `hodnoty zůstaly stejné: ${cz?.altitude}/${cz?.distance}/${cz?.battery} → ${en?.altitude}/${en?.distance}/${en?.battery}`);
  check(!!en && /^Altitude: .+ · Distance: .+ · Battery: .+% · Signal/.test(enText), 'anglický text bez mezery před % (t() a formát)');

  await page.selectOption('#set-lang', 'cs');
  await page.waitForFunction(() => document.documentElement.lang === 'cs', null, { timeout: 15_000 * T });
  const backText = await hudText();
  check(backText === czText, `po návratu na češtinu znovu český text: „${backText}“`);
} catch (e) {
  check(false, 'výjimka: ' + (e?.stack ?? e));
} finally {
  check(errors.length === 0, `konzole bez chyb${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
  await browser.close();
  console.log(failed ? `HUD_JAZYK_FAIL ${checks} kontrol` : `HUD_JAZYK_OK ${checks} kontrol`);
  process.exit(failed ? 1 : 0);
}
