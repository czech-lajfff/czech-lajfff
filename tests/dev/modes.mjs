// Režimy a oddělené sloty uložení (#1126): Real life, God a Sporty spuštěné adresou
// i z úvodní nabídky, vlastní klíče slotů, izolace bajtů při uložení, smazání a obnově,
// staré uložení bez pole mode a dočasné směrování ?mode=hero a ?mode=flood na Real life.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/modes.mjs
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const base = process.env.GAME_URL ?? 'http://localhost:5174/';
const SLOTS = {
  real: 'prague-life-save',
  god: 'prague-life-god-save',
  sports: 'prague-life-sports-save',
  hero: 'prague-life-hero-save',
  flood: 'prague-life-flood-save',
};
const browser = await launchBrowser({ longRun: true });
const context = await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
const page = await context.newPage();
const errors = [];
let navigating = false;
const report = (text) => { if (!(navigating && /Failed to fetch|NetworkError|aborted|Load failed/i.test(text))) errors.push(text); };
page.on('pageerror', (e) => report('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') report('console: ' + m.text()); });
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
let rendererChecked = false;

const readSlots = () => page.evaluate((slots) => Object.fromEntries(Object.entries(slots).map(([name, key]) => [name, localStorage.getItem(key)])), SLOTS);
const leave = () => page.evaluate(() => { if (window.game) window.game.autoSaveOff = true; }).catch(() => {});
const waitStarted = async () => {
  await page.waitForFunction(() => window.game?.started, null, { timeout: 180000 * T });
  await waitForSim(page, 0.25, 180000 * T);
};
async function openUrl(search) {
  const url = new URL(base);
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (!params.has('quality')) params.set('quality', 'low');
  if (!params.has('lang')) params.set('lang', 'cs');
  url.search = params.toString();
  await leave();
  navigating = true;
  await page.goto(url.href);
  navigating = false;
  if (!rendererChecked) { await checkRenderer(page); rendererChecked = true; }
}
async function openDirect(search) {
  await openUrl(search);
  await waitStarted();
}
async function openButton(search) {
  await openUrl(search);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page, { input: 'mouse', ready: false });
  await waitStarted();
}
async function setMoneyAndSave(money) {
  await page.evaluate((value) => { window.game.economy.money = value; }, money);
  return page.evaluate(() => window.game.save());
}
const parse = (raw) => JSON.parse(raw);

try {
  // Prázdné úložiště bez spuštění hry: pomocná karta na stejném původu.
  const peer = await context.newPage();
  await peer.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await peer.goto(new URL(base).href);
  await peer.evaluate(() => localStorage.clear());
  await peer.close();

  // 1. Real life adresou: vlastní slot bez pole mode.
  await openDirect('?mode=real-life');
  check('Real life adresou: režim a hráč', await page.evaluate(() => window.game.gameMode === 'real-life' && !window.game.player.godMode));
  check('Real life adresou: uložení projde', await setMoneyAndSave(1111));
  let slots = await readSlots();
  check('Real life: peníze v prague-life-save, bez pole mode', parse(slots.real).money === 1111 && parse(slots.real).mode === undefined);
  check('Real life: ostatní sloty jsou prázdné', slots.god === null && slots.sports === null && slots.hero === null && slots.flood === null);
  const realBase = slots.real;

  // 2. Sporty adresou: vlastní slot a mode=sports.
  await openDirect('?mode=sports');
  check('Sporty adresou: režim Sporty', await page.evaluate(() => window.game.gameMode === 'sports'));
  check('Sporty: bez Auto Life a bez otevírací doby obchodu Real life', await page.evaluate(() => {
    const g = window.game;
    return !g.phone.extraApps.some((app) => app.id === 'auto-life')
      && g.settingsMenu.autoMode?.visible() === false
      && g.pauseMenu.actions.autoVisible?.() === false
      && g.setAutoModeEnabled(false) === false
      && g.mall.realLife() === false;
  }));
  check('Sporty adresou: uložení projde', await setMoneyAndSave(2222));
  slots = await readSlots();
  check('Sporty: vlastní slot s mode=sports', parse(slots.sports).money === 2222 && parse(slots.sports).mode === 'sports');
  check('uložení Sportů nezměnilo bajty Real life', slots.real === realBase);
  const sportsBase = slots.sports;

  // 3. God adresou: vlastní slot a mode=god.
  await openDirect('?mode=god');
  check('God adresou: božský hráč', await page.evaluate(() => window.game.player.godMode === true));
  check('God adresou: uložení projde', await setMoneyAndSave(3333));
  slots = await readSlots();
  check('God: vlastní slot s mode=god', parse(slots.god).money === 3333 && parse(slots.god).mode === 'god');
  check('uložení Godu nezměnilo Real life ani Sporty', slots.real === realBase && slots.sports === sportsBase);
  check('God: Auto Life a otevírací doba obchodu podle základního režimu', await page.evaluate(() => {
    const g = window.game;
    return g.phone.extraApps.some((app) => app.id === 'auto-life')
      && g.settingsMenu.autoMode?.visible() === true
      && g.pauseMenu.actions.autoVisible?.() === true
      && g.setAutoModeEnabled(false) === true
      && g.mall.realLife() === true;
  }));
  const godBase = slots.god;

  // 4. Načtení vlastního slotu v každém režimu a uložení beze změny ostatních bajtů.
  await openDirect('?mode=real-life');
  check('Real life načte svých 1111 Kč', await page.evaluate(() => window.game.economy.money === 1111));
  await setMoneyAndSave(1112);
  slots = await readSlots();
  check('uložení Real life nezměnilo God ani Sporty', slots.god === godBase && slots.sports === sportsBase);
  const realAfterSave = slots.real;

  await openDirect('?mode=sports');
  check('Sporty načtou svých 2222 Kč', await page.evaluate(() => window.game.economy.money === 2222));
  await setMoneyAndSave(2221);
  slots = await readSlots();
  check('uložení Sportů nezměnilo Real life ani God', slots.real === realAfterSave && slots.god === godBase && slots.sports !== sportsBase);
  const sportsAfterSave = slots.sports;

  await openDirect('?mode=god');
  check('God načte svých 3333 Kč', await page.evaluate(() => window.game.economy.money === 3333));
  await setMoneyAndSave(3334);
  slots = await readSlots();
  check('uložení Godu nezměnilo Real life ani Sporty', slots.real === realAfterSave && slots.sports === sportsAfterSave && slots.god !== godBase);
  const godAfterSave = slots.god;

  // 5. Smazání v jednom režimu (Sporty) přes telefon: ostatní sloty beze změny.
  await openDirect('?mode=sports');
  await page.keyboard.press('KeyP');
  await page.click('#phone [data-a="credits"]');
  await page.click('#phone [data-a="reset"]');
  await page.click('#phone [data-a="resetYes"]');
  await page.keyboard.press('KeyP');
  slots = await readSlots();
  check('smazání Sportů: slot je prázdný', slots.sports === null && slots.real === realAfterSave && slots.god === godAfterSave,
    `sporty ${slots.sports === null ? 'prázdné' : 'zůstaly'}, ostatní ${slots.real === realAfterSave && slots.god === godAfterSave ? 'beze změny' : 'změněny'}`);

  // 6. Obnova novějšího i poškozeného sportovního slotu: obnovovací odkaz zachová mode=sports
  //    a ostatní sloty zůstanou bajtově stejné.
  const newerSports = JSON.stringify({ ...parse(sportsAfterSave), v: parse(sportsAfterSave).v + 1, money: 4444 });
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SLOTS.sports, newerSports]);
  await leave();
  await openUrl('?mode=sports');
  await page.waitForSelector('#loading [data-i18n="ui.saveRetry"]', { timeout: 180000 * T });
  slots = await readSlots();
  check('novější sportovní slot nabídne obnovu a zůstane beze změny', slots.sports === newerSports && slots.real === realAfterSave && slots.god === godAfterSave);
  navigating = true;
  await page.click('#loading [data-i18n="ui.saveRetry"]');
  await page.waitForFunction(() => {
    const p = new URLSearchParams(location.search);
    return p.get('mode') === 'sports' && p.get('title') === '1';
  }, null, { timeout: 180000 * T });
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  navigating = false;
  slots = await readSlots();
  check('obnova Sportů zachová mode=sports a bajty všech slotů',
    new URL(page.url()).searchParams.get('mode') === 'sports' && slots.sports === newerSports && slots.real === realAfterSave && slots.god === godAfterSave);

  const damagedSports = '{"v":9,"pos":[120,-340],"money":';
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SLOTS.sports, damagedSports]);
  await leave();
  await openUrl('?mode=sports');
  await page.waitForSelector('#loading [data-i18n="ui.saveRetry"]', { timeout: 180000 * T });
  slots = await readSlots();
  check('poškozený sportovní slot nabídne obnovu a zůstane beze změny',
    slots.sports === damagedSports && slots.real === realAfterSave && slots.god === godAfterSave);
  navigating = true;
  await page.click('#loading [data-i18n="ui.saveRetry"]');
  await page.waitForFunction(() => {
    const p = new URLSearchParams(location.search);
    return p.get('mode') === 'sports' && p.get('title') === '1';
  }, null, { timeout: 180000 * T });
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  navigating = false;
  slots = await readSlots();
  check('obnova Sportů po poškozeném JSON zachová mode=sports a bajty všech slotů',
    new URL(page.url()).searchParams.get('mode') === 'sports' && slots.sports === damagedSports && slots.real === realAfterSave && slots.god === godAfterSave);

  // 7. Staré uložení bez pole mode se načte v Real life a jeho bajty se načtením nezmění.
  const oldSave = JSON.stringify({ ...parse(realAfterSave), money: 4444 });
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SLOTS.real, oldSave]);
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SLOTS.sports, sportsAfterSave]);
  await openDirect('?mode=real-life');
  check('staré uložení bez mode se načte (4444 Kč)', await page.evaluate(() => window.game.economy.money === 4444 && window.game.started));
  slots = await readSlots();
  check('načtení starého uložení nezměnilo jeho bajty ani ostatní sloty',
    slots.real === oldSave && slots.sports === sportsAfterSave && slots.god === godAfterSave);

  // 8. ?mode=hero a ?mode=flood zatím používají slot Real life.
  await openButton('?mode=hero');
  check('?mode=hero použije Real life slot (4444 Kč)', await page.evaluate(() => window.game.gameMode === 'real-life' && window.game.economy.money === 4444));
  await setMoneyAndSave(5555);
  slots = await readSlots();
  check('?mode=hero uloží do prague-life-save bez hero slotu',
    parse(slots.real).money === 5555 && slots.hero === null && slots.sports === sportsAfterSave && slots.god === godAfterSave);
  const realAfterHero = slots.real;

  await openButton('?mode=flood');
  check('?mode=flood použije Real life slot (5555 Kč)', await page.evaluate(() => window.game.gameMode === 'real-life' && window.game.economy.money === 5555));
  await setMoneyAndSave(6666);
  slots = await readSlots();
  check('?mode=flood uloží do prague-life-save bez flood slotu',
    parse(slots.real).money === 6666 && slots.flood === null && slots.sports === sportsAfterSave && slots.god === godAfterSave && slots.real !== realAfterHero);
  const realAfterFlood = slots.real;

  // Pérákův alias je dočasná relace, ale základní gameMode zůstává real-life:
  // Auto Life a otevírací doba obchodu se řídí podle něj, pauza Auto Life nenabídne.
  await openDirect('?heroTrial=1');
  check('Pérák ?heroTrial=1: Auto Life a otevírací doba obchodu jako Real life', await page.evaluate(() => {
    const g = window.game;
    return g.heroTrial === true && g.gameMode === 'real-life'
      && g.phone.extraApps.some((app) => app.id === 'auto-life')
      && g.settingsMenu.autoMode?.visible() === true
      && g.pauseMenu.actions.autoVisible?.() === false
      && g.setAutoModeEnabled(false) === true
      && g.mall.realLife() === true;
  }));

  // 9. Spuštění Real life, Sportů a Goda z úvodní nabídky; přepnutí karty na Real life
  //    z nabídky otevřené ve Sportech musí změnit relaci a načíst slot Real life.
  await openUrl('?title=1&mode=sports');
  await page.waitForSelector('#title-modes', { timeout: 180000 * T });
  check('úvodní nabídka nabízí Real life, God a Sporty',
    await page.locator('#title-modes [data-mode="real-life"]').isVisible() &&
    await page.locator('#title-modes [data-mode="god"]').isVisible() &&
    await page.locator('#title-modes [data-mode="sports"]').isVisible());
  check('úvodní nabídka otevřená ve Sportech je v režimu Sporty',
    await page.locator('#title-modes [data-mode="sports"]').getAttribute('aria-current') === 'true');
  const beforeTitleReal = await readSlots();
  await leave();
  navigating = true;
  await page.click('#title-modes [data-mode="real-life"]');
  await page.waitForURL((url) => url.searchParams.get('mode') === 'real-life' && !url.searchParams.has('title'), { timeout: 60000 * T });
  await waitStarted();
  navigating = false;
  check('karta Real life ve Sportech přepne relaci a načte jeho slot (6666 Kč)',
    await page.evaluate(() => window.game.gameMode === 'real-life' && !window.game.player.godMode && window.game.economy.money === 6666));
  slots = await readSlots();
  check('Real life z nabídky nezměnil bajty slotů', slots.real === realAfterFlood && slots.sports === sportsAfterSave && slots.god === godAfterSave &&
    slots.real === beforeTitleReal.real && slots.sports === beforeTitleReal.sports && slots.god === beforeTitleReal.god);
  await setMoneyAndSave(6667);
  slots = await readSlots();
  check('uložení z Real life v nabídce změní jen jeho slot', parse(slots.real).money === 6667 &&
    slots.sports === sportsAfterSave && slots.god === godAfterSave && slots.hero === null && slots.flood === null);
  const realAfterTitleSave = slots.real;

  await openUrl('?title=1');
  await page.waitForSelector('#title-modes', { timeout: 180000 * T });
  const beforeTitleSports = await readSlots();
  navigating = true;
  await page.click('#title-modes [data-mode="sports"]');
  await page.waitForURL((url) => url.searchParams.get('mode') === 'sports' && !url.searchParams.has('title'), { timeout: 60000 * T });
  await waitStarted();
  navigating = false;
  check('Sporty z nabídky načtou svůj slot (2221 Kč)',
    await page.evaluate(() => window.game.gameMode === 'sports' && window.game.economy.money === 2221));
  slots = await readSlots();
  check('Sporty z nabídky nezměnily bajty ostatních slotů', slots.real === beforeTitleSports.real && slots.sports === beforeTitleSports.sports && slots.god === beforeTitleSports.god);
  await setMoneyAndSave(2222);
  slots = await readSlots();
  check('uložení ze Sportů v nabídce změní jen jejich slot', parse(slots.sports).money === 2222 && slots.sports !== beforeTitleSports.sports &&
    slots.real === realAfterTitleSave && slots.god === godAfterSave && slots.hero === null && slots.flood === null);
  const sportsAfterTitleSave = slots.sports;

  await openUrl('?title=1');
  await page.waitForSelector('#title-modes', { timeout: 180000 * T });
  const beforeTitleGod = await readSlots();
  navigating = true;
  await page.click('#title-modes [data-mode="god"]');
  await page.waitForFunction(() => {
    const p = new URLSearchParams(location.search);
    return p.get('mode') === 'god' && p.get('title') === '1';
  }, null, { timeout: 180000 * T });
  await page.waitForSelector('#title-modes', { timeout: 180000 * T });
  navigating = false;
  check('God z nabídky přepne relaci na God', await page.locator('#title-modes [data-mode="god"]').getAttribute('aria-current') === 'true');
  await startGame(page, { input: 'mouse', ready: false });
  await waitStarted();
  check('God z nabídky načte svůj slot (3334 Kč)',
    await page.evaluate(() => window.game.player.godMode === true && window.game.economy.money === 3334));
  slots = await readSlots();
  check('God z nabídky nezměnil bajty ostatních slotů',
    slots.real === beforeTitleGod.real && slots.sports === beforeTitleGod.sports && slots.god === beforeTitleGod.god);
  await setMoneyAndSave(3335);
  slots = await readSlots();
  check('uložení z Goda v nabídce změní jen jeho slot', parse(slots.god).money === 3335 && slots.god !== beforeTitleGod.god &&
    slots.real === realAfterTitleSave && slots.sports === sportsAfterTitleSave && slots.hero === null && slots.flood === null);

  // 10. Uložený auto režim se v Godu po načtení dopočítá (základní gameMode je real-life).
  const autoFrom = await page.evaluate(() => {
    const key = 'prague-life-god-save';
    const save = JSON.parse(localStorage.getItem(key));
    const from = Date.now() - 60_000;
    save.auto = { version: 1, enabled: true, cursorMs: from, seed: 7, decision: 0, spentCents: 0,
      usedOpportunityIds: [], active: null, diary: [],
      prefs: { nature: 'relaxed', dailyCents: 60_000, renew: false } };
    localStorage.setItem(key, JSON.stringify(save));
    return from;
  });
  await openDirect('?mode=god');
  check('God: uložený zapnutý auto režim se po načtení dopočítá', await page.evaluate((from) => {
    const g = window.game;
    return g.player.godMode === true && g.autoState?.enabled === true && g.autoState.cursorMs > from;
  }, autoFrom));

  check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 5).join(' | '));
} finally {
  await browser.close();
}
if (fails.length) {
  console.log('SELHALO:', fails.join(', '));
  process.exitCode = 1;
} else {
  console.log('Režimy a oddělené sloty: všechny kontroly prošly.');
}
