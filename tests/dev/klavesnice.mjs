// Klávesnicová smlouva rozhraní (#248): první fokus, úplné pořadí Tab, past fokusu,
// Esc zavírá jen nejvyšší okno a vrací fokus na prvek, odkud se okno otevřelo.
// Doplňuje stávající testy (menu.mjs – šipky/HOME/END karet; a11y.mjs – vybrané kontroly
// nastavení/telefonu/dialogu; hero-briefing.mjs – Esc zpět na kartu Péráka).
// Použití: GAME_URL=http://localhost:5174/ PW_GL=swiftshader node tests/dev/klavesnice.mjs
import assert from 'node:assert/strict';
import { launchBrowser, gameUrl, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
let checks = 0;
let failed = false;
const ok = (msg) => { checks++; console.log(`✓ ${msg}`); };

try {
  const context = await browser.newContext({
    viewport: { width: 800, height: 450 }, locale: 'cs-CZ', reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await fixClock(page);

  const ev = (fn, arg) => page.evaluate(fn, arg);
  const active = () => ev(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return null;
    return {
      tag: el.tagName, id: el.id, a: el.dataset.a ?? null, act: el.dataset.act ?? null,
      mode: el.dataset.mode ?? null, nav: el.dataset.nav ?? null, quality: el.dataset.quality ?? null, pressed: el.getAttribute('aria-pressed'),
      text: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40),
    };
  });
  const blurActive = () => ev(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  const setupTabbables = (rootSel) => ev((sel) => {
    const root = document.querySelector(sel);
    if (!root) return null;
    const selector = 'button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex]:not([tabindex="-1"])';
    const list = [...root.querySelectorAll(selector)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
    window.__kb = list;
    return list.map((el) => ({
      tag: el.tagName, id: el.id, a: el.dataset.a ?? null, act: el.dataset.act ?? null,
      mode: el.dataset.mode ?? null, nav: el.dataset.nav ?? null,
      text: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40),
    }));
  }, rootSel);
  const activeIndex = () => ev(() => Array.isArray(window.__kb) ? window.__kb.indexOf(document.activeElement) : -1);
  const tabCycle = async (rootSel, label, { focusFirst = true } = {}) => {
    const expected = await setupTabbables(rootSel);
    assert.ok(expected && expected.length > 0, `${label}: žádné focusovatelné prvky v ${rootSel}`);
    if (focusFirst) expected[0] && await ev(() => window.__kb[0].focus());
    const start = await activeIndex();
    assert.ok(start >= 0, `${label}: fokus není uvnitř okna (${JSON.stringify(await active())})`);
    for (let k = 1; k <= expected.length; k++) {
      await page.keyboard.press('Tab');
      assert.equal(await activeIndex(), (start + k) % expected.length,
        `${label}: Tab ${k}/${expected.length} mimo pořadí (${JSON.stringify(await active())})`);
    }
    for (let k = 1; k <= expected.length; k++) {
      await page.keyboard.press('Shift+Tab');
      assert.equal(await activeIndex(), (start - k + expected.length * 2) % expected.length,
        `${label}: Shift+Tab ${k}/${expected.length} mimo pořadí (${JSON.stringify(await active())})`);
    }
    // Fokus mimo otevřené okno se Tabem i Shift+Tabem vrátí dovnitř, nikdy neuteče.
    await blurActive();
    await page.keyboard.press('Tab');
    assert.equal(await activeIndex(), 0, `${label}: Tab zvenčí nevrátí fokus na první prvek`);
    await blurActive();
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeIndex(), expected.length - 1, `${label}: Shift+Tab zvenčí nevrátí fokus na poslední prvek`);
    expected[0] && await ev(() => window.__kb[0].focus());
    return expected;
  };
  const waitOpen = (fn, label) => page.waitForFunction(fn, null, { timeout: 30_000 }).catch(() => { throw new Error(`Timeout: ${label}`); });

  const url = gameUrl({ title: true });
  url.searchParams.set('lang', 'cs');
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await page.waitForSelector('#loading.title-ready #title-modes');

  // --- hlavní nabídka ---
  let first = await active();
  assert.equal(first?.id, 'start-btn', 'hlavní nabídka: první fokus není na start-btn');
  const titleItems = await tabCycle('#loading', 'hlavní nabídka');
  assert.equal(titleItems[0].id, 'look-btn', 'cyklus sleduje pořadí od horního ovládání');
  ok(`hlavní nabídka: první fokus #start-btn, ${titleItems.length} prvků Tab v pořadí a uzavřená past`);

  // Pérák briefing je nativní modální dialog nad nabídkou.
  await page.locator('[aria-controls="title-more-actions"]').click();
  await page.locator('#title-planned-button').click();
  await page.locator('#title-planned [data-mode="hero"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => document.querySelector('#hero-briefing')?.hasAttribute('open'), 'Pérák briefing se neotevřel');
  assert.equal((await active())?.act, 'close', 'Pérák briefing: první fokus není na Zavřít');
  const briefingItems = await tabCycle('dialog[open]', 'Pérák briefing');
  assert.deepEqual(briefingItems.map((x) => x.tag), ['A', 'A', 'BUTTON', 'BUTTON']);
  await page.keyboard.press('Escape');
  await waitOpen(() => !document.querySelector('#hero-briefing')?.hasAttribute('open'), 'Pérák briefing se nezavřel');
  assert.ok(await page.locator('#title-planned').isVisible(), 'Esc zavře jen briefing a ponechá připravované režimy dostupné');
  assert.equal((await active())?.mode, 'hero', 'Esc z briefingu nevrátil fokus na kartu Péráka');
  ok(`Pérák briefing: fokus Zavřít, ${briefingItems.length} prvků Tab (odkazy i tlačítka), Esc jen briefing a zpět na kartu`);

  // --- nastavení z hlavní nabídky ---
  await page.locator('#settings-btn').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.settingsMenu.open, 'nastavení se neotevřelo');
  const chosen = await active();
  assert.ok(chosen?.quality && chosen.pressed === 'true', 'nastavení: první fokus není na zvolené kvalitě');
  const settingsItems = await tabCycle('#settings', 'nastavení');
  assert.equal(settingsItems[settingsItems.length - 1].act, 'close');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.settingsMenu.open, 'nastavení se nezařelo');
  assert.equal((await active())?.id, 'settings-btn', 'nastavení: Esc nevrátí fokus na tlačítko Nastavení');
  ok(`nastavení: první fokus na zvolené kvalitě, ${settingsItems.length} prvků Tab včetně cyklu, Esc zpět na #settings-btn`);

  // --- hra, pauza a nastavení nad pauzou ---
  await startGame(page, { input: 'mouse', force: true });
  await page.waitForFunction(() => window.game.started && window.game.telemetry.frames.stats().frames > 5, null, { timeout: 60_000 });
  await page.keyboard.press('Escape');
  await waitOpen(() => window.game.pauseMenu.open, 'pauza se neotevřela');
  assert.equal((await active())?.act, 'resume', 'pauza: první fokus není na Pokračovat');
  await page.keyboard.press('Tab');
  assert.equal((await active())?.act, 'save', 'pauza: Tab nepřesune fokus na Uložit');
  await page.keyboard.press('Tab');
  assert.equal((await active())?.act, 'settings', 'pauza: Tab nepřesune fokus na Nastavení');
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.settingsMenu.open, 'nastavení z pauzy se neotevřelo');
  assert.equal((await active())?.pressed, 'true', 'nastavení z pauzy: první fokus není na zvolené kvalitě');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.settingsMenu.open, 'nastavení z pauzy se nezavřelo');
  assert.equal(await page.evaluate(() => window.game.pauseMenu.open && window.game.paused), true, 'Esc ze nastavení zavřel i pauzu');
  assert.equal((await active())?.act, 'settings', 'Esc z nastavení v pauze nevrátil fokus na Nastavení v pauze');
  ok('nastavení nad pauzou: Esc zavře jen nastavení, pauza zůstane a fokus se vrátí na Nastavení v pauze');
  await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
  await page.locator('#pause [data-act="look"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.lookMenu.open, 'vzhled z pauzy se neotevřel');
  assert.equal(await page.locator('#pause').isVisible(), false, 'pauza zůstala vidět pod vzhledem');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.lookMenu.open, 'vzhled z pauzy se nezavřel');
  assert.equal(await page.evaluate(() => window.game.pauseMenu.open && window.game.paused), true, 'Esc ze vzhledu v pauze zavřel pauzu');
  assert.equal(await page.locator('#pause').isVisible(), true, 'pauza se po zavření vzhledu nevrátila');
  assert.equal((await active())?.act, 'look', 'Esc ze vzhledu v pauze nevrátil fokus na Vzhled postavy');
  ok('vzhled nad pauzou: Esc zavře jen vzhled, pauza se vrátí a fokus je na tlačítku Vzhled postavy');
  await page.locator('#pause [data-act="photo"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.photoMode.active, 'fotorežim z pauzy se neotevřel');
  assert.equal(await page.locator('#pause').isVisible(), false, 'pauza zůstala vidět pod fotorežimem');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.photoMode.active, 'fotorežim z pauzy se nezavřel');
  assert.equal(await page.evaluate(() => window.game.pauseMenu.open && window.game.paused), true, 'Esc z fotorežimu v pauze zavřel pauzu');
  assert.equal(await page.locator('#pause').isVisible(), true, 'pauza se po zavření fotorežimu nevrátila');
  assert.equal((await active())?.act, 'photo', 'Esc z fotorežimu nevrátil fokus na Fotostudio v pauze');
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.photoMode.active, 'druhé otevření fotorežimu z pauzy selhalo');
  await page.locator('#studio-close').click();
  await waitOpen(() => !window.game.photoMode.active, 'tlačítko Zavřít fotorežim z pauzy nezavřelo');
  assert.equal(await page.evaluate(() => window.game.pauseMenu.open && window.game.paused), true, 'Zavřít ve fotorežimu v pauze zavřelo pauzu');
  assert.equal(await page.locator('#pause').isVisible(), true, 'pauza se po tlačítku Zavřít nevrátila');
  assert.equal((await active())?.act, 'photo', 'Tlačítko Zavřít nevrátilo fokus na Fotostudio v pauze');
  ok('fotorežim nad pauzou: Esc i Zavřít zavřou jen fotorežim, pauza se vrátí a fokus je na tlačítku Fotostudio');
  await page.locator('#pause [data-act="help"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.phone.open, 'nápověda z pauzy se neotevřela');
  assert.equal(await page.evaluate(() => window.game.pauseMenu.open && window.game.paused), true, 'pauza se pod nápovědou ztratila');
  assert.equal(await page.locator('#pause').isVisible(), false, 'pauza zůstala vidět pod nápovědou');
  assert.equal((await active())?.a, 'home', 'nápověda v telefonu: první fokus není na Zpět');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'nápověda z pauzy se nezavřela');
  assert.equal(await page.evaluate(() => window.game.pauseMenu.open && window.game.paused), true, 'pauza se po zavření nápovědy nevrátila');
  assert.equal(await page.locator('#pause').isVisible(), true, 'pauza není po zavření nápovědy vidět');
  assert.equal((await active())?.act, 'help', 'Esc z nápovědy nevrátil fokus na Nápovědu v pauze');
  ok('nápověda nad pauzou: Esc zavře jen telefon s nápovědou, pauza se vrátí a fokus je na tlačítku Nápověda');

  // Vrstvy nad nápovědou otevřenou z pauzy: Esc zavírá postupně mapu/dialog, telefon a až nakonec pauzu.
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.phone.open, 'druhé otevření nápovědy z pauzy selhalo');
  await page.locator('#phone [data-a="home"]').click();
  await page.locator('#phone [data-a="map"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.maps.bigOpen, 'mapa z nápovědy v pauze se neotevřela');
  assert.equal(await page.evaluate(() => window.game.phone.open), false, 'telefon zůstal otevřený pod mapou v pauze');
  assert.equal(await page.locator('#phone').isVisible(), false, 'telefon zůstal vidět pod mapou v pauze');
  assert.equal(await page.locator('#pause').isVisible(), false, 'pauza zůstala vidět pod mapou v pauze');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.maps.bigOpen, 'mapa z nápovědy v pauze se nezavřela');
  assert.equal(await page.evaluate(() => window.game.phone.open), true, 'telefon se po mapě v pauze nevrátil');
  assert.equal((await active())?.a, 'map', 'Esc z mapy v pauze nevrátil fokus na tlačítko Mapa');
  assert.equal(await page.locator('#pause').isVisible(), false, 'pauza se ukázala pod vráceným telefonem');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon po mapě v pauze se nezavřel');
  assert.equal(await page.locator('#pause').isVisible(), true, 'pauza se po zavření telefonu s mapou nevrátila');
  assert.equal((await active())?.act, 'help', 'Esc po mapě nevrátil fokus na Nápovědu v pauze');
  ok('nápověda z pauzy → mapa: Esc zavře jen mapu, telefon se vrátí na Mapa, další Esc pauzu a fokus Nápověda');
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.phone.open, 'třetí otevření nápovědy z pauzy selhalo');
  await page.locator('#phone [data-a="home"]').click();
  await page.locator('#phone [data-a="airport"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.hud.dialogOpen, 'dialog letiště z nápovědy v pauze se neotevřel');
  assert.equal(await page.locator('#phone').isVisible(), false, 'telefon zůstal vidět pod dialogem v pauze');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.hud.dialogOpen, 'dialog letiště z nápovědy v pauze se nezavřel');
  assert.equal(await page.evaluate(() => window.game.phone.open), true, 'telefon se po dialogu z nápovědy v pauze nevrátil');
  assert.equal((await active())?.a, 'airport', 'Esc z dialogu v pauze nevrátil fokus na tlačítko Letiště');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon po dialogu v pauze se nezavřel');
  assert.equal(await page.locator('#pause').isVisible(), true, 'pauza se po dialogu v pauze nevrátila');
  assert.equal((await active())?.act, 'help', 'Esc po dialogu nevrátil fokus na Nápovědu v pauze');
  ok('nápověda z pauzy → dialog: Esc zavře jen dialog, telefon se vrátí na Letiště, další Esc pauzu a fokus Nápověda');

  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.paused, 'pauza se nezavřela');

  // --- telefon: otevírání i návrat fokusu na původní prvek ---
  const opener = await ev(() => {
    const b = document.createElement('button');
    b.id = 'kb-opener'; b.textContent = 'opener';
    b.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:.01';
    document.body.append(b); b.focus(); return document.activeElement === b;
  });
  assert.equal(opener, true, 'testovací opener nešel zaměřit');
  await page.keyboard.press('KeyP');
  await waitOpen(() => window.game.phone.open, 'telefon se neotevřel');
  assert.equal((await active())?.a, 'weather', 'telefon: první fokus není první prvek obrazovky (Počasí)');
  const phoneItems = await tabCycle('#phone', 'telefon');
  assert.equal(phoneItems.length > 20, true);
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon se nezavřel');
  assert.equal((await active())?.id, 'kb-opener', 'telefon: Esc nevrátí fokus na opener');
  ok(`telefon: první fokus na Počasí, ${phoneItems.length} prvků Tab, Esc zavře jen telefon a vrátí fokus`);

  // Aplikace s <details><summary> (body řidiče) musí být dosažitelná Tabem.
  await page.keyboard.press('KeyP');
  await waitOpen(() => window.game.phone.open, 'telefon se neotevřel');
  await page.locator('#phone [data-a="driver-points"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('#phone summary').waitFor();
  assert.equal((await active())?.a, 'home', 'aplikace body řidiče: první fokus není na Zpět');
  const driverItems = await tabCycle('#phone', 'telefon – body řidiče');
  assert.equal(driverItems.some((x) => x.tag === 'SUMMARY'), true, 'summary v aplikaci body řidiče není v pořadí Tab');
  await page.locator('#phone summary').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#phone details').evaluate((el) => el.open), true, 'summary nejde otevřít Enterem');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon z aplikace body řidiče se nezavřel');
  ok('telefon – body řidiče: summary je v pořadí Tab a Enter ho otevře, Esc zavře telefon');

  // Aplikace s textarea (parkour) musí být dosažitelná Tabem.
  await page.keyboard.press('KeyP');
  await waitOpen(() => window.game.phone.open, 'telefon se neotevřel');
  await page.locator('#phone [data-a="parkour"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('#phone #parkour-import').waitFor();
  assert.equal((await active())?.a, 'home', 'parkour: první fokus není na Zpět');
  const parkourItems = await tabCycle('#phone', 'telefon – parkour');
  assert.equal(parkourItems.some((x) => x.id === 'parkour-import'), true, 'textarea parkour není v pořadí Tab');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon z parkouru se nezavřel');
  ok('telefon – parkour: textarea je v pořadí Tab, Esc zavře telefon');

  // Nastavení otevřené z telefonu: Esc zavře jen nastavení a vrátí fokus do telefonu.
  await page.keyboard.press('KeyP');
  await waitOpen(() => window.game.phone.open, 'telefon se neotevřel');
  await page.locator('#phone [data-a="settings"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.settingsMenu.open, 'nastavení z telefonu se neotevřelo');
  assert.equal(await page.evaluate(() => window.game.phone.open), false, 'telefon zůstal otevřený pod nastavením');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.settingsMenu.open, 'nastavení z telefonu se nezavřelo');
  assert.equal(await page.evaluate(() => window.game.phone.open), true, 'telefon se po zavření nastavení nevrátil');
  assert.equal((await active())?.a, 'settings', 'Esc z nastavení nevrátil fokus na aplikaci Nastavení v telefonu');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon se po nastavení nezavřel');
  assert.equal((await active())?.id, 'kb-opener', 'Esc po telefonu otevřeném z nastavení nevrátil fokus na původní opener');
  ok('nastavení nad telefonem: Esc zavře jen nastavení, telefon se vrátí a fokus je na jeho Nastavení; další Esc vrátí opener');

  // Mapa z telefonu: Esc zavře jen mapu, telefon se vrátí na původní místo s fokusem na Mapa.
  await page.keyboard.press('KeyP');
  await waitOpen(() => window.game.phone.open, 'telefon pro mapu se neotevřel');
  await page.locator('#phone [data-a="map"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.maps.bigOpen, 'mapa z telefonu se neotevřela');
  assert.equal(await page.evaluate(() => window.game.phone.open), false, 'telefon zůstal otevřený pod mapou');
  assert.equal(await page.locator('#phone').isVisible(), false, 'telefon zůstal vidět pod mapou');
  assert.equal((await active())?.id, 'bigmap-canvas', 'mapa z telefonu: fokus není na plátně mapy');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.maps.bigOpen, 'mapa z telefonu se nezavřela');
  assert.equal(await page.evaluate(() => window.game.phone.open), true, 'telefon se po zavření mapy nevrátil');
  assert.equal(await page.locator('#phone').isVisible(), true, 'telefon není po zavření mapy vidět');
  assert.equal((await active())?.a, 'map', 'Esc z mapy nevrátil fokus na aplikaci Mapa v telefonu');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon po mapě se nezavřel');
  assert.equal((await active())?.id, 'kb-opener', 'Esc po mapě z telefonu nevrátil původní opener');
  ok('mapa z telefonu: Esc zavře jen mapu, telefon se vrátí na původní místo a fokus je na tlačítku Mapa');

  // Dialog nad telefonem: Esc zavře jen dialog a fokus se vrátí na tlačítko v telefonu.
  await page.keyboard.press('KeyP');
  await waitOpen(() => window.game.phone.open, 'telefon se neotevřel');
  await page.locator('#phone [data-a="tickets"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('#phone [data-a="buy"]').first().waitFor();
  await page.locator('#phone [data-a="buy"]').first().focus();
  const dialogOpener = await ev(() => { window.__kbOpener = document.activeElement; return true; });
  assert.equal(dialogOpener, true);
  await ev(() => window.game.hud.dialog('Kontrola', '<p>tělo</p>', [{ label: 'A', action() {} }, { label: 'B', action() {} }]));
  await page.waitForSelector('#dialog:not(.hidden)');
  assert.equal((await active())?.text, '1. A', 'dialog: první fokus není na první volbě');
  const dialogItems = await tabCycle('#dialog', 'dialog nad telefonem');
  assert.equal(dialogItems.length, 3);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#dialog', { state: 'hidden' });
  assert.equal(await page.evaluate(() => window.game.phone.open), true, 'Esc v dialogu zavřel i telefon');
  assert.equal(await ev(() => document.activeElement === window.__kbOpener), true, 'Esc v dialogu nevrátil fokus na původní tlačítko');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon se nezavřel');
  ok(`dialog nad telefonem: první volba, ${dialogItems.length} tlačítka Tab v cyklu, Esc jen dialog a zpět na tlačítko`);

  // Dialogy otevírané z aplikací telefonu: Esc vrátí telefon na původní obrazovku a fokus na aplikaci.
  await waitOpen(() => window.game.canTravel, 'hráč není venku pěšky pro dialogy z telefonu');
  for (const [app, label] of [['airport', 'letiště'], ['tramdriver', 'řidiče tramvaje'], ['police', 'policii']]) {
    await page.keyboard.press('KeyP');
    await waitOpen(() => window.game.phone.open, `telefon pro ${label} se neotevřel`);
    await page.locator(`#phone [data-a="${app}"]`).focus();
    await page.keyboard.press('Enter');
    await waitOpen(() => window.game.hud.dialogOpen, `dialog ${label} se neotevřel`);
    assert.equal(await page.evaluate(() => window.game.phone.open), false, `telefon zůstal otevřený pod dialogem ${label}`);
    assert.equal(await page.locator('#phone').isVisible(), false, `telefon zůstal vidět pod dialogem ${label}`);
    assert.ok(await page.locator('#dialog button').first().evaluate((el) => el === document.activeElement), `dialog ${label}: fokus není na první volbě`);
    await page.keyboard.press('Escape');
    await waitOpen(() => !window.game.hud.dialogOpen, `dialog ${label} se nezavřel`);
    assert.equal(await page.evaluate(() => window.game.phone.open), true, `telefon se po zavření dialogu ${label} nevrátil`);
    assert.equal(await page.locator('#phone').isVisible(), true, `telefon není po zavření dialogu ${label} vidět`);
    assert.equal((await active())?.a, app, `Esc z dialogu ${label} nevrátil fokus na jeho tlačítko v telefonu`);
    await page.keyboard.press('Escape');
    await waitOpen(() => !window.game.phone.open, `telefon po dialogu ${label} se nezavřel`);
    assert.equal((await active())?.id, 'kb-opener', `Esc po dialogu ${label} nevrátil původní opener`);
  }
  ok('dialogy z telefonu (letiště, řidič tramvaje, policie): Esc zavře jen dialog, telefon se vrátí a fokus je na otevírajícím tlačítku');

  // Bydlení -> Vzhled: Esc vrátí telefon na obrazovku Bydlení s fokusem na tlačítko Vzhled.
  await ev(async () => {
    const g = window.game;
    const { FLATS } = await import('/src/activities/flatLogic.ts');
    const flat = FLATS[0];
    window.__kbInteriorCurrent = g.interiors.current;
    g.interiors.current = { type: 'flat', name: 'Bydlení' };
    g.flats.home = { id: flat.id, tenure: 'owned', month: 0, day: 1, inside: false };
  });
  await page.keyboard.press('KeyP');
  await waitOpen(() => window.game.phone.open, 'telefon pro Bydlení se neotevřel');
  await page.locator('#phone [data-a="flats"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('#phone [data-a="flat-dress"]').waitFor();
  await page.locator('#phone [data-a="flat-dress"]').focus();
  await page.keyboard.press('Enter');
  await waitOpen(() => window.game.lookMenu.open, 'vzhled z Bydlení se neotevřel');
  assert.equal(await page.evaluate(() => window.game.phone.open), false, 'telefon zůstal otevřený pod vzhledem');
  assert.equal(await page.locator('#phone').isVisible(), false, 'telefon zůstal vidět pod vzhledem');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.lookMenu.open, 'vzhled z Bydlení se nezavřel');
  assert.equal(await page.evaluate(() => window.game.phone.open), true, 'telefon se po zavření vzhledu z Bydlení nevrátil');
  assert.equal(await page.locator('#phone').isVisible(), true, 'telefon není po zavření vzhledu vidět');
  assert.equal((await active())?.a, 'flat-dress', 'Esc z vzhledu nevrátil fokus na tlačítko Vzhled v Bydlení');
  assert.equal(await page.locator('#phone [data-a="flat-dress"]').count(), 1, 'obrazovka Bydlení se neobnovila na stejném místě');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.phone.open, 'telefon po Bydlení se nezavřel');
  assert.equal((await active())?.id, 'kb-opener', 'Esc po Bydlení nevrátil původní opener');
  await ev(() => {
    const g = window.game;
    g.interiors.current = window.__kbInteriorCurrent ?? null;
    delete window.__kbInteriorCurrent;
    g.flats.home = undefined;
  });
  ok('telefon – Bydlení → Vzhled: Esc zavře jen vzhled, telefon se vrátí na obrazovku Bydlení a fokus je na tlačítku Vzhled');

  // --- velká mapa ---
  await ev(() => document.getElementById('kb-opener').focus());
  await page.keyboard.press('KeyM');
  await waitOpen(() => window.game.maps.bigOpen, 'velká mapa se neotevřela');
  // Načtení služeb dokreslí legendu asynchronně; test musí mít ustálený seznam prvků Tab.
  await page.waitForFunction(() => /Hasičská stanice/.test(document.getElementById('bigmap-legend')?.textContent ?? ''), null, { timeout: 30_000 });
  assert.equal((await active())?.id, 'bigmap-canvas', 'velká mapa: první fokus není na plátno mapy');
  const mapItems = await tabCycle('#bigmap', 'velká mapa');
  assert.equal(mapItems[0].id, 'bigmap-canvas');
  assert.equal(mapItems.length >= 2, true);
  await page.locator('#bigmap-canvas').focus();
  const mapBefore = await ev(() => ({ x: window.game.maps.pan.x, z: window.game.maps.pan.z, zoom: window.game.maps.zoom, waypoint: window.game.maps.waypoint }));
  await page.keyboard.press('ArrowRight');
  const mapPanned = await ev(() => ({ ...window.game.maps.pan }));
  assert.ok(mapPanned.x > mapBefore.x, 'velká mapa: ArrowRight neposune mapu');
  await page.keyboard.press('Equal');
  const mapZoomed = await ev(() => window.game.maps.zoom);
  assert.ok(mapZoomed > mapBefore.zoom, 'velká mapa: + nezvětší zoom');
  await page.keyboard.press('Minus');
  assert.ok(await ev((z) => window.game.maps.zoom < z, mapZoomed), 'velká mapa: - nezmenší zoom');
  await page.keyboard.press('Enter');
  assert.notEqual(await ev(() => window.game.maps.waypoint), null, 'velká mapa: Enter nenastaví cíl');
  assert.equal((await active())?.id, 'bigmap-canvas', 'velká mapa: po Enteru se ztratil fokus z plátna');
  await page.keyboard.press('Tab');
  const navBefore = await active();
  assert.ok(navBefore?.nav, 'velká mapa: Tab nepřejde z plátna na navigační tlačítko');
  await page.keyboard.press('Enter');
  const navAfter = await active();
  assert.equal(navAfter?.nav, navBefore.nav, 'velká mapa: Enter na navigačním tlačítku ztratil fokus');
  assert.equal(await ev(() => document.activeElement?.getAttribute('aria-pressed')), 'true', 'velká mapa: Enter neaktivoval navigační tlačítko');
  ok(`velká mapa: fokus na plátno, ${mapItems.length} prvků Tab v cyklu, šipky/+/-/Enter fungují a fokus drží`);

  // Dialog nad mapou: Esc zavře jen dialog, mapa i fokus na plátně zůstanou.
  await page.locator('#bigmap-canvas').focus();
  await ev(() => { window.__kbMapOpener = document.activeElement; window.game.hud.dialog('Mapa', '<p>x</p>', [{ label: 'A', action() {} }]); });
  await page.waitForSelector('#dialog:not(.hidden)');
  assert.equal((await active())?.text, '1. A', 'dialog nad mapou: první fokus není na volbě');
  const mapDialogItems = await tabCycle('#dialog', 'dialog nad mapou');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#dialog', { state: 'hidden' });
  assert.equal(await page.evaluate(() => window.game.maps.bigOpen), true, 'Esc v dialogu nad mapou zavřel mapu');
  assert.equal(await ev(() => document.activeElement === window.__kbMapOpener), true, 'Esc v dialogu nad mapou nevrátil fokus na plátno');
  await page.keyboard.press('Escape');
  await waitOpen(() => !window.game.maps.bigOpen, 'velká mapa se nezavřela');
  assert.equal(await page.evaluate(() => window.game.paused), false, 'Esc na mapě otevřel pauzu');
  assert.equal((await active())?.id, 'kb-opener', 'Esc na mapě nevrátil fokus na opener');
  ok(`dialog nad mapou: ${mapDialogItems.length} prvky Tab v cyklu, Esc jen dialog a zpět na plátno; Esc mapy vrátí opener`);

  // M také zavře mapu a vrátí fokus na opener.
  await page.keyboard.press('KeyM');
  await waitOpen(() => window.game.maps.bigOpen, 'velká mapa se neotevřela');
  await page.keyboard.press('KeyM');
  await waitOpen(() => !window.game.maps.bigOpen, 'velká mapa se M nezavřela');
  assert.equal((await active())?.id, 'kb-opener', 'M na mapě nevrátilo fokus na opener');
  ok('velká mapa: M mapu zavře a vrátí fokus na původní prvek');

  await ev(() => document.getElementById('kb-opener')?.remove());
  assert.deepEqual(errors, [], `chyby v konzoli: ${errors.join(' | ')}`);
  console.log(`KLAVESNICE_OK ${checks} kontrol`);
} catch (e) {
  failed = true;
  console.error('✗ ' + (e?.stack ?? e));
} finally {
  await browser.close();
  process.exit(failed ? 1 : 0);
}
