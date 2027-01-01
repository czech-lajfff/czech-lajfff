import { captureScreenshot } from '../lib/screenshot.mjs';
// Lokalizace v prohlížeči: první spuštění s anglickým prohlížečem (en-GB) → hra v angličtině.
// Projde hlavní nabídku, pauzu, nastavení, telefon a všechny jeho aplikace, mapu, dialogy MHD, letiště,
// interiér a pár interakcí. Ve viditelném textu nesmí být česká diakritika mimo vlastní jména (výjimky:
// tests/fixtures/i18n-proper-names.json + jména z herních dat: památky, zastávky, ulice, místa). Pak přepne
// jazyk za běhu na češtinu (bez reloadu) a ověří překreslení. Bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/i18n.mjs [outDir]
//   PW_SWIFTSHADER=1 → přibalené Chromium se SwiftShaderem a ?quality=low (jako CI)
//   PW_BROWSER=firefox|webkit → jiný engine se softwarovým WebGL (Firefox pod xvfb-run)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { mkdirSync, readFileSync } from 'node:fs';
import { engine, launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv.slice(2).find((a) => !/^https?:/.test(a)) ?? 'test-results';
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
if (soft) url.searchParams.set('quality', 'low');
url.searchParams.set('title', '1');
const T = soft ? 4 : 1;
mkdirSync(out, { recursive: true });
const PROPER = JSON.parse(readFileSync(new URL('../fixtures/i18n-proper-names.json', import.meta.url), 'utf8')).words;

const browser = await launchBrowser();
console.log(`prohlížeč: ${engine} ${browser.version()}`);
// čistý profil s anglickým prohlížečem: jazyk se musí zvolit podle navigator.language
const context = await browser.newContext({ locale: 'en-GB', viewport: soft ? { width: 800, height: 450 } : { width: 1280, height: 720 } });
const page = await context.newPage();
await page.emulateMedia({ reducedMotion: 'reduce' });
await fixClock(page);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });

let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const g = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 15_000 * T, polling: 100 }).catch(() => {});
const frames = (n = 3) => g((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

/** slova s českou diakritikou ve viditelném textu, která nejsou vlastní jména */
let allowed = new Set(PROPER);
const CZ = /[ěščřžýáíéúůňťďĚŠČŘŽÝÁÍÉÚŮŇŤĎ]/;
const offenders = (text) => [...new Set((text.match(/[\p{L}’]+/gu) ?? []).filter((w) => CZ.test(w) && !allowed.has(w)))];
let checks = 0;
const where = [];
async function visibleIs(label) {
  const text = await g(() => document.body.innerText);
  const bad = offenders(text);
  checks++;
  if (bad.length) where.push(`${label}: ${bad.slice(0, 12).join(', ')}`);
  check(!bad.length, `${label}: bez českého textu${bad.length ? ` (nalezeno: ${bad.slice(0, 12).join(', ')})` : ''}`);
  return text;
}
const closeDialog = () => g(() => window.game.hud.closeDialog());

try {
  await page.goto(url.href);
  // úvodní obrazovka (ještě se načítá): jazyk podle prohlížeče
  await page.waitForSelector('#loading-text');
  check(await g(() => document.documentElement.lang === 'en'), 'první spuštění v en-GB prohlížeči → <html lang="en">');
  await visibleIs('úvodní obrazovka (načítání)');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  check(await g(() => window.game.settings.language === 'en'), 'nastavení: language = en');
  check(await g(() => document.querySelector('#loading .credits')?.innerText.includes('Outdoor fitness sites') ?? false),
    'úvodní titulky uvádějí zdroje venkovních posiloven');
  // hlavní nabídka (#248): karty režimů, štítky stavů, kicker a přepnutí jazyka tam i zpět
  const menuCards = await g(() => [...document.querySelectorAll(':is(#title-modes, #title-planned) .title-card')].map(card => ({
    mode: card.dataset.mode,
    name: card.querySelector('.title-card-name')?.textContent?.trim(),
    detail: card.querySelector('.title-card-detail')?.textContent?.trim(),
    state: card.querySelector('.title-card-state')?.textContent?.trim(),
    disabled: card.getAttribute('aria-disabled'),
    icons: card.querySelectorAll('.title-card-icon path').length,
  })));
  const card = Object.fromEntries(menuCards.map(c => [c.mode, c]));
  check(menuCards.length === 11 && menuCards.every(c => c.name && c.detail && c.state && c.icons === 1),
    `hlavní nabídka: ${menuCards.length} karet s ikonou, názvem, popisem a štítkem`);
  check(card['real-life']?.name === 'Real life' && card['multiplayer']?.name === 'Multiplayer'
    && card['multiplayer']?.state === 'In version 2.0' && card['mmo']?.state === 'In version 3.0'
    && card['god']?.state === 'Available' && card['simulation']?.state === 'Coming soon'
    && card['hero']?.state === 'Coming soon' && card['sports']?.state === 'Available'
    && card['tour']?.state === 'Coming soon' && card['multiplayer']?.disabled === 'true'
    && card['simulation']?.disabled === 'true' && card['hero']?.disabled === 'false',
    'hlavní nabídka: anglické názvy a štítky stavů včetně zašedlých režimů');
  check(await g(() => document.querySelector('.title-kicker')?.textContent?.trim() === 'Real life mode'
      && document.querySelector('#start-btn')?.textContent?.trim() === 'Start'),
    'hlavní nabídka: kicker Real life mode a tlačítko Start');
  await page.locator('[aria-controls="title-more-actions"]').click();
  await page.locator('#lang-switch [data-lang="cs"]').click();
  await page.waitForFunction(() => document.querySelector('#title-planned [data-mode="multiplayer"] .title-card-state')?.textContent === 'Ve verzi 2.0');
  check(await g(() => document.querySelector('#title-modes [data-mode="real-life"] .title-card-detail')?.textContent?.includes('skutečného času')
      && document.documentElement.lang === 'cs'),
    'hlavní nabídka: přepnutí na cs přeloží karty, štítky a dokument');
  await page.locator('#lang-switch [data-lang="en"]').click();
  await page.waitForFunction(() => document.querySelector('#title-planned [data-mode="multiplayer"] .title-card-state')?.textContent === 'In version 2.0');
  check(await g(() => document.querySelector('#title-modes [data-mode="real-life"] .title-card-detail')?.textContent?.includes('real time and weather')
      && document.documentElement.lang === 'en' && window.game.settings.language === 'en'),
    'hlavní nabídka: přepnutí zpět na en');
  // výjimky z herních dat: památky, místa, zastávky, stanice, směry, ulice, POI
  const names = await g(async () => {
    const lm = await import('/src/data/landmarks.ts');
    const cal = await import('/src/attractions/calendar.ts');
    const gm = window.game;
    const list = [
      ...lm.LANDMARKS.map((l) => l.name), ...Object.values(cal.VENUES).map((v) => v.name),
      ...(gm.transitSys.stops ?? []).map((s) => s.name), ...gm.transit.metroStations.map((s) => s.name), ...(gm.transit.railStations ?? []).flatMap((s) => [s.name, ...(s.departures ?? []).map((d) => d[2])]),
      ...gm.transit.routes.flatMap((r) => [r.long ?? '', ...r.variants.map((v) => v.headsign), ...r.variants.flatMap((v) => v.stops.map((s) => s.name))]),
      ...(gm.world.pois ?? []).map((p) => p.name ?? ''),
    ];
    return list;
  });
  // ulice: silniční graf se načítá líně, doplní se později
  const addNames = (list) => { for (const n of list) for (const w of String(n).match(/[\p{L}’]+/gu) ?? []) allowed.add(w); };
  addNames(names);
  await visibleIs('úvodní obrazovka');
  await captureScreenshot(page, { path: `${out}/i18n-01-start.png` });

  await startGame(page);
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 30_000 * T });
  await until(() => !!window.game.roads.graph);
  addNames(await g(() => window.game.roads.graph?.d.names ?? []));
  await g(() => { const gm = window.game; gm.time.seconds = 11 * 3600; gm.economy.money = 50000; });
  await frames(5);
  await visibleIs('HUD po startu');

  // pauza a nastavení
  await g(() => window.game.setPaused(true));
  await until(() => window.game.pauseMenu.open);
  await visibleIs('pauza');
  await g(() => window.game.openSettings());
  await until(() => window.game.settingsMenu.open);
  await visibleIs('nastavení');
  await captureScreenshot(page, { path: `${out}/i18n-02-settings.png` });
  // vzhled postavy (C3b): z pauzy, všechny volby (sukně → punčocháče, kabát → vrstva pod ním)
  await g(() => window.game.settingsMenu.close());
  await g(() => window.game.openLook());
  await until(() => window.game.lookMenu.open);
  await visibleIs('vzhled postavy');
  await page.click('[data-k="body"][data-v="woman"]');
  for (const tab of ['face', 'hair', 'extras', 'clothes']) { await page.click(`[data-tab="${tab}"]`); await visibleIs(`vzhled postavy: ${tab}`); }
  await page.click('[data-k="bottomKind"][data-v="aline"]');
  await visibleIs('vzhled postavy: sukně');
  await page.click('[data-k="kind"][data-v="coat"]');
  await visibleIs('vzhled postavy: zimní kabát');
  await captureScreenshot(page, { path: `${out}/i18n-02b-look.png` });
  await g(() => window.game.lookMenu.close());
  await g(() => window.game.setPaused(false));
  await frames(3);

  // telefon a všechny aplikace (kromě akcí s vedlejšími účinky)
  const SKIP = new Set(['save', 'sound', 'settings', 'reset']);
  await g(() => window.game.phone.toggle(true));
  await until(() => window.game.phone.open);
  await visibleIs('telefon: plocha');
  const apps = await g(() => [...document.querySelectorAll('#phone .app')].map((a) => a.dataset.a));
  check(apps.length >= 15, `telefon: ${apps.length} aplikací (${apps.join(', ')})`);
  for (const a of apps) {
    if (SKIP.has(a)) continue;
    await g((a) => { const gm = window.game; if (!gm.phone.open) gm.phone.toggle(true); document.querySelector(`#phone [data-a="${a}"]`)?.click(); }, a);
    await frames(3);
    await visibleIs(`telefon → ${a}`);
    // podobrazovky: seznam zvířat, navigace ke kolu
    for (const sub of ['zoo-pass', 'ap:courier:bike']) {
      if (await g((s) => !!document.querySelector(`#phone [data-a="${s}"]`), sub)) {
        await g((s) => document.querySelector(`#phone [data-a="${s}"]`).click(), sub);
        await frames(2);
        await visibleIs(`telefon → ${a} → ${sub}`);
      }
    }
    if (await g(() => window.game.hud.dialogOpen)) await closeDialog();
    if (await g(() => window.game.maps.bigOpen)) await g(() => window.game.maps.toggleBig(false));
    await g(() => { const gm = window.game; if (!gm.phone.open) gm.phone.toggle(true); });
    await g(() => document.querySelector('#phone [data-a="home"]')?.click());
  }
  await captureScreenshot(page, { path: `${out}/i18n-03-phone.png` });
  await g(() => window.game.phone.toggle(false));
  // Testovací smyčka prošla i aplikací Dron; ukončit let, aby jeho HUD neovlivnil další obrazovky.
  if (await g(() => !!document.getElementById('drone-hud'))) {
    await page.keyboard.press('Escape');
    await until(() => !document.getElementById('drone-hud'));
    check(await g(() => !document.getElementById('drone-hud')), 'dron po otestování aplikace ukončen (Escape)');
  }

  // mapa s legendou a navigací (cíl kliknutím)
  await g(() => window.game.maps.toggleBig(true));
  await until(() => window.game.maps.bigOpen);
  await g(() => { const gm = window.game; const p = gm.player.pos; gm.maps.waypoint = { x: p.x + 600, z: p.z + 200, get label() { return 'x'; } }; gm.maps.drawBig(); });
  await frames(5);
  await g(() => window.game.maps.drawBig());
  await visibleIs('mapa');
  await captureScreenshot(page, { path: `${out}/i18n-04-map.png` });
  await g(() => window.game.maps.toggleBig(false));
  await frames(10);
  await visibleIs('navigace na HUD');
  await g(() => { window.game.maps.waypoint = null; });

  // dialogy: metro, MHD, vlaky, přívoz, noční uzel, řidič tramvaje, letiště, Zoo, kluziště, fontána, závod
  const dialogs = [
    ['metro', () => { const gm = window.game; gm.metro.openMenu(gm.transit.metroStations[0]); }],
    ['vlaky: odjezdová tabule', () => { const gm = window.game; const st = gm.transit.railStations?.[0]; if (st) gm.transitSys.openBoard(st); }],
    ['noční tramvaje', () => { const gm = window.game, s = gm.time.seconds; gm.time.seconds = 3600; gm.transitSys.nightBoard('Lazarská'); gm.time.seconds = s; }],
    ['řidič tramvaje', () => window.game.tramDriver.openMenu()],
    ['letiště', () => window.game.airport.menu()],
    ['Zoo: pokladna', () => window.game.attractions.zoo.cashDesk()],
    ['kluziště', () => window.game.attractions.rink.buy()],
    ['fontána', () => window.game.attractions.fountain.rent()],
    ['závod člunů', () => window.game.attractions.race.dialog()],
  ];
  for (const [label, fn] of dialogs) {
    await g(fn);
    await frames(2);
    await visibleIs(`dialog: ${label}`);
    await closeDialog();
  }
  // přívoz: hlášení na zastávce (notifikace)
  await g(() => { const gm = window.game; const r = gm.transit.routes.find((x) => x.mode === 'ferry'); if (r) gm.transitSys.ferryInfo(r, r.variants[0].stops[0].name); });
  await frames(2);
  await visibleIs('přívoz: jízdní řád');

  // interakce (E/F): kolo, metro, zastávka, interiér
  const prompt = async (label, place) => {
    await g(place);
    // po skoku dál než 100 m simulace chvíli stojí a připravuje ulici (Game.preparingStreet): počkat na simulovaný čas, ne jen na snímky
    await g(() => window.game.waitSim(0.3));
    await frames(6);
    const p = await g(() => document.getElementById('hud-prompt').innerText);
    check(p.trim().length > 0, `${label}: výzva „${p.trim()}“`);
    await visibleIs(`interakce: ${label}`);
  };
  await prompt('e-kolo', () => { const gm = window.game; const v = gm.vehicles.vehicles.find((x) => x.kind === 'ebike' && !x.occupied); gm.player.spawn(v.pos.x + 1.5, v.pos.z); });
  await prompt('vstup do metra', () => { const gm = window.game; const e = gm.metro.entrances[0]; gm.player.spawn(e.x + 0.5, e.z); });
  await g(() => { const gm = window.game; gm.interiors.enter('pub', 'x', gm.player.pos.x, gm.player.pos.z, 7); });
  await until(() => !!window.game.interiors.scene);
  await frames(5);
  await prompt('interiér: hospoda', () => { const gm = window.game; const sp = gm.interiors.spots[0]; gm.player.pos.x = sp.x; gm.player.pos.z = sp.z - 0.5; });
  await g(() => { const gm = window.game; const s = gm.interiors.spots.find((x) => /bar/i.test(typeof x.label === 'function' ? x.label() : x.label)) ?? gm.interiors.spots[1]; s?.action(); });
  await frames(2);
  await visibleIs('interiér: nabídka');
  await captureScreenshot(page, { path: `${out}/i18n-05-interior.png` });
  await closeDialog();
  await g(() => window.game.interiors.exit());
  await until(() => !window.game.interiors.scene);
  await frames(5);

  // přepnutí jazyka za běhu: telefon zůstane otevřený a překreslí se
  await g(() => { const gm = window.game; gm.phone.toggle(true); document.querySelector('#phone [data-a="weather"]')?.click(); });
  await frames(2);
  const before = await g(() => document.querySelector('#phone h2').innerText);
  await g(() => { const gm = window.game; gm.setSettings({ ...gm.settings, language: 'cs' }); });
  await frames(3);
  const after = await g(() => document.querySelector('#phone h2').innerText);
  check(/Weather/.test(before) && /Počasí/.test(after), `telefon se překreslil bez reloadu: „${before.trim()}“ → „${after.trim()}“`);
  check(await g(() => document.getElementById('hud-help').textContent.includes('pohyb')), 'HUD nápověda česky');
  await g(() => window.game.phone.toggle(false));

  // přepnutí přes nastavení (select) tam a zpět, uloží se
  await g(() => { const gm = window.game; gm.setPaused(true); gm.openSettings(); });
  await until(() => window.game.settingsMenu.open);
  await page.selectOption('#set-lang', 'en');
  await frames(2);
  check(await g(() => document.querySelector('#settings h2').innerText === 'Settings' && document.documentElement.lang === 'en'), 'nastavení: přepnuto na English, menu překresleno');
  await visibleIs('nastavení po přepnutí na en');
  await page.selectOption('#set-lang', 'cs');
  await frames(2);
  check(await g(() => document.querySelector('#settings h2').innerText === 'Nastavení' && document.documentElement.lang === 'cs'), 'nastavení: přepnuto zpět na češtinu');
  const stored = await g(() => JSON.parse(localStorage.getItem('prague-life-settings') ?? '{}').language);
  check(stored === 'cs', `uloženo v nastavení: ${stored}`);
  await captureScreenshot(page, { path: `${out}/i18n-06-cs.png` });
  await g(() => window.game.setPaused(false));
  await frames(3);
} catch (e) {
  check(false, 'výjimka: ' + (e?.stack ?? e));
} finally {
  check(errors.length === 0, `konzole bez chyb${errors.length ? ':\n  ' + errors.slice(0, 10).join('\n  ') : ''}`);
  console.log(`\nkontrol textu: ${checks}${where.length ? `, s českým textem: ${where.length}` : ''}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
