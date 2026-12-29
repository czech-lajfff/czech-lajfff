// Nákup na vánočním trhu: skutečné klávesy, cena stržená jednou, svařák s alkoholem, opilému se nenalévá, ozdoby a zavřený
// stánek nic nenabízejí. Použití: GAME_URL=http://localhost:5174/ node tests/dev/market-sale.mjs [snímek nabídky.jpg]
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const b = await launchBrowser();
try {
  const errors = [];
  let p = await b.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  const watch = () => {
    p.setDefaultTimeout(60_000 * T);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  };
  watch();
  await fixClock(p, [2026, 12, 22]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await p.goto(url.href); await startGame(p); await checkRenderer(p); await clearWeather(p);
  /** postaví hráče před pult stánku `i` v danou hodinu a vrátí výzvu */
  const stand = (i, hour) => p.evaluate(async ([i, hour]) => {
    const g = window.game, s = g.landmarks.market.stalls[i];
    g.time.setDate(2026, 12, 22); g.time.seconds = hour * 3600;
    g.player.spawn(s.x + Math.sin(s.heading) * 2, s.z + Math.cos(s.heading) * 2, 0);
    await g.waitSim(0.5);
    return { text: document.querySelector('#hud-prompt.show')?.innerText ?? '', key: !!document.querySelector('#hud-prompt.show kbd') };
  }, [i, hour]);
  const state = () => p.evaluate(() => ({ money: window.game.economy.money, alcohol: window.game.alcohol.doses.length }));
  const open = async () => { await p.keyboard.press('KeyE', { delay: 150 }); await p.waitForFunction(() => window.game.hud.dialogOpen); return p.locator('.opts button').allInnerTexts(); };
  const pick = async (name) => { await p.locator('.opts button', { hasText: name }).click(); await p.waitForFunction(() => !window.game.hud.dialogOpen); await waitForSim(p, 0.2, Math.max(30_000, (0.2) * 6000)); };

  await p.evaluate(() => { window.game.economy.money = 1000; });
  const wine = await stand(0, 15); console.log('svařák:', wine);
  assert.ok(wine.key && /Občerstvení na trhu/.test(wine.text), 'u pultu se nabízí nákup');
  const before = await state(), menu = await open(); console.log('nabídka:', menu);
  if (process.argv[2]) { await p.setViewportSize({ width: 1280, height: 720 }); await waitForSim(p, 0.2, Math.max(30_000, (0.2) * 6000)); await p.screenshot({ path: process.argv[2], type: 'jpeg', quality: 92 }); await p.setViewportSize({ width: 640, height: 360 }); }
  await pick('Svařené víno');
  const after = await state(); console.log('po svařáku:', after);
  assert.equal(before.money - after.money, 100, 'cena se strhne jednou');
  assert.equal(after.alcohol, 0, 'samotný nákup alkohol nepřidá');
  // svařák je v ruce a účinek přichází po doušcích; dokud ho hráč nedopije, další nákup prodavač nepřijme
  assert.equal(await p.evaluate(() => window.game.snack.current?.key), 'item.mulledWine');
  await open(); await pick('Horký čaj');
  assert.equal((await state()).money, 900, 's plnou rukou se nekupuje');
  await p.evaluate(() => { const h = window.game.hud, f = h.notify; window.said = []; h.notify = function (text, ...a) { window.said.push(text); return f.call(this, text, ...a); }; });
  await waitForSim(p, 9, Math.max(30_000, (9) * 6000));
  assert.equal((await state()).alcohol, 1, 'první doušek se započítá jako alkohol');
  assert.equal(await p.evaluate(() => window.said.filter((s) => /nesmíš řídit/.test(s)).length), 1, 'zákaz řízení se oznámí jednou, hned po prvním doušku');
  // po prvním doušku se neřídí: ani auto, ani kolo, a hráč se to dozví
  const drive = await p.evaluate(async () => {
    const g = window.game, said = [], notify = g.hud.notify; g.hud.notify = function (text, ...a) { said.push(text); return notify.call(this, text, ...a); };
    const tried = ['car', 'bike'].map((kind) => { const v = g.vehicles.vehicles.find((o) => o.kind === kind && !o.queueOnly); if (v) g.vehicles.enter(v); return [kind, !!v, !!g.vehicles.current]; });
    g.hud.notify = notify; return { tried, said, banned: g.vehicles.tooDrunk() };
  });
  console.log('řízení po svařáku:', drive);
  assert.ok(drive.banned && drive.tried.some(([, there]) => there) && drive.tried.every(([, , inside]) => !inside) && drive.said.some((s) => /Po alkoholu nesmíš řídit/.test(s)), 'po svařáku hráč neřídí');
  const drop = () => p.evaluate(() => window.game.snack.discard());
  await drop();
  // alkohol se vstřebává tři čtvrtě hodiny skutečného času, zjevnou opilost (od 1,5 ‰) proto test nastaví
  await p.evaluate(() => { const g = window.game; g.economy.money = 1000; g.alcohol = { at: Date.now(), level: 1.6, doses: [] }; });
  await open(); await pick('Svařené víno');
  assert.equal((await state()).money, 1000, 'zjevně opilému se nenalévá a nic se neúčtuje');
  await open(); await pick('Horký čaj');
  // první nealkoholický nákup plní i krok Výletu po Praze s odměnou, ceny se proto čtou z výpisu plateb
  const paid = () => p.evaluate(() => window.game.economy.log.filter((e) => e.amount < 0).map((e) => e.amount).reverse());
  assert.deepEqual(await paid(), [-100, -70], 'čaj dostane a zaplatí jednou');
  assert.ok(await p.evaluate(() => window.game.trip.state.done.includes('treat')), 'nákup na trhu plní krok výletu');
  assert.equal((await state()).money, 980, 'cena 70 Kč a odměna výletu 50 Kč');
  await p.evaluate(() => { window.game.alcohol = { at: Date.now(), level: 0, doses: [] }; });
  await drop();
  await stand(3, 15); await open(); await pick('Klobása');
  assert.deepEqual(await paid(), [-100, -70, -180], 'klobása se zaplatí jednou');
  assert.equal((await state()).money, 800, 'odměna výletu podruhé nepřijde');
  await drop();
  const decor = await stand(2, 15); console.log('ozdoby:', decor);
  assert.ok(!/Občerstvení na trhu/.test(decor.text), 'ozdoby se nekupují');
  const closed = await stand(0, 23); console.log('zavřeno:', closed);
  assert.ok(/^Zavřeno/.test(closed.text) && !closed.key, 'zavřený stánek ukáže jen text');
  // telefon: tlačítko E svítí jen u otevřeného pultu, u zavřeného je pouhý text
  const phone = await b.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 0.5, hasTouch: true, isMobile: true, locale: 'cs-CZ', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36' });
  await p.close(); p = await phone.newPage(); watch();
  await fixClock(p, [2026, 12, 22]); await p.goto(url.href); await startGame(p, { input: 'touch' }); await clearWeather(p);
  const button = () => p.evaluate(() => ({ ready: window.game.touch.buttons.get('e').classList.contains('ready'), offer: window.game.offerKeys.e }));
  const openText = await stand(0, 15), openE = await button(), shutText = await stand(0, 23), shutE = await button();
  console.log('telefon, otevřeno:', openText, openE, 'zavřeno:', shutText, shutE);
  assert.ok(openE.ready && openE.offer && !shutE.ready && !shutE.offer && /^Zavřeno/.test(shutText.text), 'na telefonu je E nabídnuté jen u otevřeného stánku');
  assert.deepEqual(errors, []);
  console.log('OK');
} finally { await b.close(); }
